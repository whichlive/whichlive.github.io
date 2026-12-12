// Live2D 風の立ち絵：部品（img/chieri-rig/・img/iori-rig/・img/pino-rig/・img/suzu-rig/・img/milili-rig/・img/mememe-rig/・img/rikumu-rig/・img/rurun-rig/）を WebGL のメッシュで動かす。キャラは rig.json の char で決まる（表情・動きの表は CHARS）。
// 呼吸（胸が上下）・頭のゆれと傾き・髪のなびき（頭の動きに遅れてついてくる）・腕の関節・まばたき・口パク。
// 使い方：const live = await ChieriLive.create(canvas, 'img/chieri-rig/');
//         live.set({ face:'笑顔' })            // WhichLive の表情名（FACES のキー）
//         live.set({ talking:true })          // 口パク
//         live.set({ motion:'wave', expr:'smile', tilt:-4 })  // 個別に指定してもよい
//         live.stop() / live.start()
// 座標はすべて元の絵（1024x1536）の px。view = 描く範囲 [x, y, w, h]。
(function () {
  const DEG = Math.PI / 180;
  // 部品の画像にも、このファイルと同じ ?v= を付ける（画像だけ直した時も番号を上げる。付けないと F5 でも古い画像が出続けた）
  const VER = new URL(document.currentScript.src).search;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  // 読み込みに失敗したら少し待って2回までやり直す（まとめて読むと、たまに1枚落ちることがある）
  const img = (src, n = 2) => new Promise((ok, ng) => { const i = new Image(); i.onload = () => ok(i);
    i.onerror = () => n ? setTimeout(() => img(src + (src.includes('?') ? '&' : '?') + 'r=' + n, n - 1).then(ok, ng), 400) : ng(new Error(src)); i.src = src; });
  function spring(s, target, dt, k, damp) { const a = k * (target - s.x) - damp * s.v; s.v += a * dt; s.x += s.v * dt; }

  // 腕の動き。u 上腕・f 前腕・h 手首（度）、hand 手の形。t はその身振りを始めてからの秒、T は通しの時間。
  // ベクターアバターの作法（S:\_Vector-Avator の motion-rules R10〜R14）：形を作って止め、話の拍に小さく振り下ろす。揺れ続けない。
  const drift = (T, k = 0) => Math.sin(T * 1.1 + k) * 0.6 + Math.sin(T * 0.53 + k * 2) * 0.6;       // 止めている間のわずかな動き
  const beatAtSec = [0.75, 1.65, 2.45, 3.5, 4.3, 5.4], hit = (t, k = 0) => { let v = 0;                // 拍：すっと下げて、ゆっくり戻る（1 秒に 1 回くらい）
    for (const b of beatAtSec) { const d = t - b - k; if (d > 0 && d < 0.7) v = Math.max(v, d < 0.14 ? smooth(0, 0.14, d) : 1 - smooth(0.14, 0.7, d)); } return v; };
  const idleArm = (T, R, k = 0) => ({ u: R.u - 6 + 1.2 * Math.sin(T * 1.6 + k), f: R.f - 8 + 2.2 * Math.sin(T * 1.6 - 0.6 + k), h: 0, hand: 'relax' });
  // 手をふる：3 往復して止め、少し間をおいてまた振る
  const waveSwing = t => { const c = t % 3.4; return c < 2.1 ? Math.sin(c * 9) * smooth(0, 0.3, c) * (1 - smooth(1.7, 2.1, c)) : 0; };
  const MOTIONS = {
    idle: { L: (t, R, T) => idleArm(T, R), R: (t, R, T) => idleArm(T, R, 1.3) },
    wave: { L: (t, R, T) => idleArm(T, R), R: t => ({ u: 50, f: 150 + 15 * waveSwing(t), h: 7 * waveSwing(t - 0.08), hand: 'open' }) },
    // 指さし：元の絵と同じく、腕を斜め上へ伸ばして指さす。ドヤっぽく指先を小さく弾ませる
    point: { L: (t, R, T) => idleArm(T, R), R: (t, R, T) => ({ u: 100 + drift(T), f: 108 - 5 * hit(t), h: 10, hand: 'point' }) },
    explain: { L: (t, R, T) => idleArm(T, R), R: (t, R, T) => ({ u: 34 + drift(T) - 3 * hit(t), f: 112 + drift(T, 1) - 14 * hit(t), h: 4 - 10 * hit(t, 0.05), hand: 'palm_up' }) },
    fist: { L: (t, R, T) => idleArm(T, R), R: (t, R, T) => ({ u: 36 + drift(T), f: 150 - 13 * hit(t), h: 0, hand: 'fist' }) },
    // 考える：元の絵と同じく、画面の右の手をあごに寄せ、人さし指を立ててあごに当てる。左の手はお腹の前（over：髪の前に描く、handTop：手を袖口の上に描く、ul・fl：手前に出した腕を短く見せる）
    think: { L: () => ({ u: 14, f: -70, h: 0, over: 1 }), R: t => ({ u: 20 + Math.sin(t * 1.3), f: -150 + 1.5 * Math.sin(t * 1.5), h: -20, ul: 0.75, fl: 0.8, hand: 'point', over: 1, handTop: 1 }) },
    // 両手でびっくり：元の絵と同じく、両手をにぎってあごの下で合わせる（腕は手前に出すので短く見せる）
    hands: { L: t => ({ u: 22 + 1.5 * Math.sin(t * 3), f: -136, h: 5, ul: 0.6, fl: 0.8, hand: 'fist', over: 1, handTop: 1 }), R: t => ({ u: 22 + 1.5 * Math.sin(t * 3 + 0.5), f: -136, h: 5, ul: 0.6, fl: 0.8, hand: 'fist', over: 1, handTop: 1 }) },
    // 頬に両手：両手を開いて頬の横に寄せる（うれしい・かわいい）
    cheeks: { L: t => ({ u: 30 + 2 * Math.sin(t * 4), f: -150, h: -30, hand: 'open', over: 1, handTop: 1 }), R: t => ({ u: 30 + 2 * Math.sin(t * 4 + 0.5), f: -150, h: -30, hand: 'open', over: 1, handTop: 1 }) },
    cheer: { L: (t, R, T) => ({ u: 116 + drift(T), f: 160 - 12 * hit(t), h: 0, hand: 'open' }), R: (t, R, T) => ({ u: 120 + drift(T, 1), f: 163 - 12 * hit(t, 0.06), h: 0, hand: 'open' }) },
  };
  // 表情：目・閉じた口・眉（patch：目・口をまとめた絵、イオリの特別な表情）
  const EXPRS = {
    niko: { eye: 'eye_open', mouth: 'mouth_n', brow: 'base', blink: true },
    smile: { eye: 'eye_smile', mouth: 'mouth_n', brow: 'base' },
    laugh: { eye: 'eye_smile', mouth: 'mouth_smile', brow: 'base' },
    talk: { eye: 'eye_open', mouth: 'mouth_smile', brow: 'base', blink: true },   // 話す：口を開けた笑顔（元の絵と同じ）
    wink: { eye: 'eye_wink', mouth: 'mouth_n', brow: 'base' },
    neutral: { eye: 'eye_open', mouth: 'mouth_u', brow: 'base', blink: true },
    surprise: { eye: 'eye_surprise', mouth: 'mouth_surprise', brow: 'expr_surprise', blink: true },
    trouble: { eye: 'eye_trouble', mouth: 'mouth_trouble', brow: 'expr_trouble', blink: true },
  };
  // WhichLive の表情名 → 動き・表情・頭の傾き
  const FACES = {
    '手をふる': { motion: 'wave', expr: 'niko', tilt: -3 },
    '考える': { motion: 'think', expr: 'niko', tilt: 4 },
    '指さしドヤ': { motion: 'point', expr: 'smile', tilt: -3 },
    '両手でびっくり': { motion: 'hands', expr: 'surprise', tilt: 0 },
    '考えてウインク': { motion: 'think', expr: 'wink', tilt: 6 },
    '手をふって大笑い': { motion: 'wave', expr: 'laugh', tilt: -5 },
    '笑顔': { motion: 'idle', expr: 'niko', tilt: -2 },
    '話す': { motion: 'explain', expr: 'talk', tilt: -1 },
    '困る': { motion: 'idle', expr: 'trouble', tilt: 4 },
    '驚く': { motion: 'idle', expr: 'surprise', tilt: 0 },
  };
  // 立ち絵の画像名（img/chieri/<名前>.webp）→ 表情名
  const BY_FILE = { wave_niko: '手をふる', think: '考える', point_doya: '指さしドヤ', hands_surprise: '両手でびっくり', think_wink: '考えてウインク',
    wave_oowarai: '手をふって大笑い', niko: '笑顔', talk: '話す', trouble: '困る', surprise: '驚く' };
  // ちえり以外の身振り（12/12）。up：腕を高めに上げる角度。絵の枠の下の端が肩に近いキャラは、上げないと手が枠の外に隠れる
  // lean：立てた前腕を外へ倒す角度（髪が大きく、手が髪の後ろに隠れるキャラ）
  // high：両手を上げる時の二の腕の角度（イオリは高く上げると、脇の下に元の絵の腕の跡が見える）
  // 手の形：relax 力を抜いた手・palm 差し出す手・point 指さし・fist グー・base 開いた手（元の絵）
  const armMoves = (up = 0, lean = 0, chest = false, high = 98) => {
    const rest = (t, R, T) => idleArm(T, R), U = up, F = up * 0.5;
    const M = { idle: MOTIONS.idle,
      // 片手を差し出して話す
      talk1: { L: rest, R: (t, R, T) => ({ u: 30 + U + drift(T) - 3 * hit(t), f: 116 + F + drift(T, 1) - 14 * hit(t), h: 4 - 9 * hit(t, 0.05), hand: 'palm' }) },
      // 指を1本立てて「ここ」と強調する
      point: { L: rest, R: (t, R, T) => ({ u: 36 + U + drift(T), f: 152 + F * 0.4 - lean - 12 * hit(t), h: -4 * hit(t, 0.05), hand: 'point' }) },
      // こぶしを軽くにぎって力を込める
      fist: { L: rest, R: (t, R, T) => ({ u: 34 + U + drift(T), f: 148 + F * 0.4 - lean - 15 * hit(t), h: 0, hand: 'fist' }) },
      wave: { L: rest, R: t => ({ u: 46 + U, f: 150 + F * 0.4 - lean + 14 * waveSwing(t), h: 7 * waveSwing(t - 0.08), hand: 'open' }) },
      // 両手を差し出す（左右で高さと拍をずらす）
      both: { L: (t, R, T) => ({ u: 24 + U + drift(T), f: 98 + F - 9 * hit(t, 0.1), h: 3, hand: 'palm' }), R: (t, R, T) => ({ u: 29 + U + drift(T, 2), f: 110 + F - 12 * hit(t), h: 4, hand: 'palm' }) },
      // 胸に手：袖が細いキャラ（イオリ・ピノ）だけ。ほかは二の腕が襟や胸の飾りに重なるので、こぶしの身振りにする
      ...(chest && { chest: { L: rest, R: (t, R, T) => ({ u: 24 + drift(T) * 0.6, f: -105 - F * 1.5 + 4 * hit(t), h: 0, hand: 'relax', mid: 1 }) } }),
      cheer: { L: (t, R, T) => ({ u: high + U * 0.5 + drift(T), f: 152 - lean * 0.4 - 12 * hit(t), h: 0, hand: 'fist' }), R: (t, R, T) => ({ u: high + 4 + U * 0.5 + drift(T, 1), f: 157 - lean * 0.4 - 12 * hit(t, 0.06), h: 0, hand: 'fist' }) },
      startle: { L: (t, R, T) => ({ u: 38 + U + drift(T), f: 134 + F * 0.6 - lean, h: 4, hand: 'open' }), R: (t, R, T) => ({ u: 42 + U + drift(T, 1), f: 141 + F * 0.6 - lean, h: 4, hand: 'open' }) } };
    M.chest = M.chest || M.fist; return M;
  };
  // FACES の say：話し始めたらすぐする身振り（話し終わると motion に戻る。短いセリフでも腕が動く）
  // 話している間に入れ替える身振りと、入れ替えてよい表情
  const ARM_GESTURES = ['talk1', 'point', 'both', 'idle', 'fist', 'chest', 'idle'], ARM_LIVELY = new Set(['ふつう', '笑顔', '話す', 'いたずら', 'いたずら口閉じ', 'てへぺろ', '大笑い']);
  const IORI = {
    MOTIONS: armMoves(0, 0, true),
    EXPRS: {
      base: { eye: 'eye_open', mouth: 'mouth_n', brow: 'base', blink: true },
      niko: { eye: 'eye_smile', mouth: 'mouth_smile', brow: 'smile' },   // 笑った目には二重まぶたの線だけ。水色の眉は brow_smile（12/10 眉が消えていた）
      surprise: { eye: 'eye_surprise', mouth: 'mouth_surprise', brow: 'expr_surprise', blink: true },
      trouble: { eye: 'eye_trouble', mouth: 'mouth_trouble', brow: 'expr_trouble', blink: true },
      doya: { patch: 'doya' }, itazura: { patch: 'itazura' }, itazura_close: { patch: 'itazura_close' }, niyari: { patch: 'niyari' }, tehepero: { patch: 'tehepero' },
    },
    FACES: {
      'ふつう': { motion: 'idle', say: 'talk1', expr: 'base', tilt: -1 },
      '笑顔': { motion: 'idle', say: 'both', expr: 'niko', tilt: -3 },
      '驚く': { motion: 'startle', expr: 'surprise', tilt: 0 },
      '困る': { motion: 'idle', expr: 'trouble', tilt: 5 },
      'ドヤ': { motion: 'point', expr: 'doya', tilt: -6, chin: -5 },
      'いたずら': { motion: 'talk1', expr: 'itazura', tilt: 4 },
      'いたずら口閉じ': { motion: 'idle', expr: 'itazura_close', tilt: 4 },
      'にやり': { motion: 'chest', expr: 'niyari', tilt: -4, chin: -3 },
      'てへぺろ': { motion: 'wave', expr: 'tehepero', tilt: 8 },
    },
    BY_FILE: { base: 'ふつう', niko: '笑顔', surprise: '驚く', trouble: '困る', doya: 'ドヤ', itazura: 'いたずら', itazura_close: 'いたずら口閉じ', niyari: 'にやり', tehepero: 'てへぺろ' },
    start: { expr: 'base', tilt: -1 },
  };
  // ピノ：手の絵は1種。身振りはイオリと同じ（armMoves）。眉は前髪の上に描く薄い紫の線（ちえりと同じ）。
  // 鼻は口の部品に入っている。帽子は前髪の層
  const PINO = {
    MOTIONS: IORI.MOTIONS,
    EXPRS: {
      base: { eye: 'eye_open', mouth: 'mouth_n', brow: 'base', blink: true },
      niko: { eye: 'eye_smile', mouth: 'mouth_smile', brow: 'base' },
      talk: { eye: 'eye_open', mouth: 'mouth_smile', brow: 'base', blink: true },
      surprise: { eye: 'eye_surprise', mouth: 'mouth_surprise', brow: 'expr_surprise', blink: true },
      trouble: { eye: 'eye_trouble', mouth: 'mouth_trouble', brow: 'expr_trouble', blink: true },
      doya: { eye: 'eye_closed', mouth: 'mouth_n', brow: 'base' },
      jito: { eye: 'eye_half', mouth: 'mouth_n', brow: 'base' },
    },
    FACES: {
      'ふつう': { motion: 'idle', say: 'talk1', expr: 'base', tilt: -1 },
      '笑顔': { motion: 'idle', say: 'both', expr: 'niko', tilt: -3 },
      '話す': { motion: 'talk1', expr: 'talk', tilt: -1 },
      '驚く': { motion: 'startle', expr: 'surprise', tilt: 0 },
      '困る': { motion: 'idle', expr: 'trouble', tilt: 5 },
      'ドヤ': { motion: 'point', expr: 'doya', tilt: -6 },
      'ジト目': { motion: 'idle', expr: 'jito', tilt: 3 },
    },
    BY_FILE: { base: 'ふつう', niko: '笑顔', talk: '話す', surprise: '驚く', trouble: '困る', doya: 'ドヤ', jito: 'ジト目' },
    start: { expr: 'base', tilt: -1 },
  };
  // すず：手の絵は1種なので、腕はイオリ・ピノと同じ。メガネは前髪の上（rig.json の glasses）
  const SUZU = {
    MOTIONS: IORI.MOTIONS,
    EXPRS: {
      base: { eye: 'eye_open', mouth: 'mouth_n', brow: 'base', blink: true },
      niko: { eye: 'eye_closed', mouth: 'mouth_smile', brow: 'base' },   // 12/10「笑顔は目を閉じて笑ってていい」。閉じた目は eye_closed にそろえる（eye_smile は元の絵より高く、目が2種類に見えた）
      talk: { eye: 'eye_open', mouth: 'mouth_smile', brow: 'base', blink: true },
      // 驚く・困る：元の表情シートの目・口をまとめた絵（patch）。眉は前髪に隠れるので、眉の部品を上に描く
      surprise: { patch: 'surprise', brow: 'expr_surprise' },
      trouble: { patch: 'trouble', brow: 'expr_trouble' },
      doya: { eye: 'eye_closed', mouth: 'mouth_n', brow: 'base' },
      oowarai: { eye: 'eye_closed', mouth: 'mouth_a', brow: 'base' },
    },
    FACES: {
      'ふつう': { motion: 'idle', say: 'talk1', expr: 'base', tilt: -1 },
      '笑顔': { motion: 'idle', say: 'both', expr: 'niko', tilt: -3 },
      '話す': { motion: 'talk1', expr: 'talk', tilt: -1 },
      '驚く': { motion: 'startle', expr: 'surprise', tilt: 0 },
      '困る': { motion: 'idle', expr: 'trouble', tilt: 5 },
      'ドヤ': { motion: 'point', expr: 'doya', tilt: -6, chin: -4 },
      '大笑い': { motion: 'cheer', expr: 'oowarai', tilt: -5 },
    },
    BY_FILE: { base: 'ふつう', niko: '笑顔', talk: '話す', surprise: '驚く', trouble: '困る', doya: 'ドヤ', oowarai: '大笑い' },
    start: { expr: 'base', tilt: -1 },
  };
  // みりり（12/12 に作り直し）：元の絵を平塗りで描き直してから部品に分けた（ほかの4人と同じ作り方。S:\_Vector-Avator\sprite\milili2022 の build.py）。腕も動く
  const MILILI = {
    MOTIONS: IORI.MOTIONS,
    EXPRS: {
      base: { eye: 'eye_open', mouth: 'mouth_n', brow: 'base', blink: true },
      niko: { eye: 'eye_smile', mouth: 'mouth_smile', brow: 'base' },
      talk: { eye: 'eye_open', mouth: 'mouth_smile', brow: 'base', blink: true },
      surprise: { eye: 'eye_surprise', mouth: 'mouth_surprise', brow: 'expr_surprise', blink: true },
      trouble: { eye: 'eye_trouble', mouth: 'mouth_trouble', brow: 'expr_trouble', blink: true },
      doya: { eye: 'eye_closed', mouth: 'mouth_n', brow: 'base' },
      jito: { eye: 'eye_half', mouth: 'mouth_n', brow: 'base' },
    },
    FACES: {
      'ふつう': { motion: 'idle', say: 'talk1', expr: 'base', tilt: -1 },
      '笑顔': { motion: 'idle', say: 'both', expr: 'niko', tilt: -3 },
      '話す': { motion: 'talk1', expr: 'talk', tilt: -1 },
      '驚く': { motion: 'startle', expr: 'surprise', tilt: 0 },
      '困る': { motion: 'idle', expr: 'trouble', tilt: 4 },
      'ドヤ': { motion: 'point', expr: 'doya', tilt: -5, chin: -4 },
      'ジト目': { motion: 'idle', expr: 'jito', tilt: 3 },
    },
    BY_FILE: { base: 'ふつう', niko: '笑顔', talk: '話す', surprise: '驚く', trouble: '困る', doya: 'ドヤ', jito: 'ジト目' },
    start: { expr: 'base', tilt: -1 },
  };
  // めめめ（12/12）：表情の形はみりりと同じ。腕は動く（イオリ・ピノと同じ）
  const MEMEME = { ...MILILI, MOTIONS: IORI.MOTIONS, FACES: { ...MILILI.FACES, '驚く': { motion: 'startle', expr: 'surprise', tilt: 0 } } };
  // 全員に足した表情 11 種（12/12、ユーザーが候補から選んだ）。今ある目・口・眉の組み合わせ。ウインクの目（eye_wink）は左が開いた目・右が笑った目（wink.py）
  // smile：笑った目と眉（イオリは水色の眉、すずは eye_closed）。wide：わくわくの目（すずの驚いた目はメガネと合わず、ルルンは見開いて見えるので、開いた目）。laugh：大笑いの口（リクム・ルルンは mouth_a が小さいので、笑った口を大きくする）
  const moreExprs = ({ smile = 'eye_smile', brow = 'base', wide = 'eye_surprise', laugh = { mouth: 'mouth_a' } } = {}) => ({
    wink1: { eye: 'eye_wink', mouth: 'mouth_smile', brow: 'base' },           // ちえりの wink（考えてウインク、口を閉じる）とは別
    hohoemi: { eye: smile, mouth: 'mouth_n', brow },
    oowarai: { eye: smile, ...laugh, brow },
    wakuwaku: { eye: wide, mouth: 'mouth_smile', brow: 'expr_surprise', blink: true },
    tokuige: { eye: 'eye_closed', mouth: 'mouth_smile', brow: 'base' },
    pokan: { eye: 'eye_open', mouth: 'mouth_o', brow: 'expr_surprise', blink: true },
    nigawarai: { eye: smile, mouth: 'mouth_e', brow: 'expr_trouble' },
    fuan: { eye: 'eye_open', mouth: 'mouth_trouble', brow: 'expr_trouble', blink: true },
    shonbori: { eye: 'eye_half', mouth: 'mouth_trouble', brow: 'expr_trouble' },
    akire: { eye: 'eye_half', mouth: 'mouth_e', brow: 'base' },
    niyake: { eye: 'eye_half', mouth: 'mouth_smile', brow: 'base' },
  });
  const BIG = { mouth: 'mouth_smile', grow: 1.25 };
  const MORE_FILES = { wink: 'ウインク', hohoemi: 'ほほえみ', oowarai: '大笑い', wakuwaku: 'わくわく', tokuige: '得意げ', pokan: 'ぽかん', nigawarai: '苦笑い', fuan: '不安', shonbori: 'しょんぼり', akire: 'あきれ', niyake: 'にやけ' };
  // ちえりには talk1・both がないので、代わりに explain
  const moreFaces = (talk = 'talk1', both = 'both') => ({
    'ウインク': { motion: 'point', expr: 'wink1', tilt: 6 },
    'ほほえみ': { motion: 'idle', say: talk, expr: 'hohoemi', tilt: -3 },
    '大笑い': { motion: 'cheer', expr: 'oowarai', tilt: -5 },
    'わくわく': { motion: 'fist', expr: 'wakuwaku', tilt: -4 },
    '得意げ': { motion: 'idle', say: 'point', expr: 'tokuige', tilt: -5, chin: -4 },
    'ぽかん': { motion: 'idle', expr: 'pokan', tilt: 3 },
    '苦笑い': { motion: 'idle', say: talk, expr: 'nigawarai', tilt: 5 },
    '不安': { motion: 'idle', expr: 'fuan', tilt: 4 },
    'しょんぼり': { motion: 'idle', expr: 'shonbori', tilt: 5, chin: 4 },
    'あきれ': { motion: 'idle', say: both, expr: 'akire', tilt: 4 },
    'にやけ': { motion: 'idle', say: talk, expr: 'niyake', tilt: -4 },
  });
  // GESTURES：話している間に入れ替える身振り（1行の中で 2〜3 回）。顔の表にない表情（考える・困るなど）では腕は変えない
  // SMILE：ときどき目を閉じて笑う時の目と眉
  const CHARS = {
    chieri: { MOTIONS, EXPRS, FACES, BY_FILE, start: { expr: 'niko', tilt: -2 },
      GESTURES: ['explain', 'fist', 'idle', 'wave', 'cheeks', 'idle'], SMILE: { eye: 'eye_smile', brow: 'base' },
      lively: new Set(['手をふる', '指さしドヤ', '手をふって大笑い', '笑顔', '話す']),
      // 髪：話している間の頭の振れで大きく揺れすぎた（12/10 ユーザー「髪の動きが激しすぎる」→ 0.45・1.8、続けて「もっと弱めて」→ 今の値）。
      // 揺れていると分かる程度に小さく、すぐ収める
      hair: { gain: 0.22, damp: 2.4 } },
    // browUnder：眉を肌の上・髪の下に描く（イオリの眉は髪と同じ水色で、端が前髪の下に入る）
    iori: { ...IORI, MOTIONS: armMoves(0, 0, true, 60), GESTURES: ARM_GESTURES, SMILE: { eye: 'eye_smile', brow: 'smile' }, lively: ARM_LIVELY, browUnder: true,
      hair: { gain: 0.22, damp: 2.4 } },   // 髪の揺れはちえりと同じ弱さ（12/11 ユーザー「イオリの髪の毛が揺れすぎ」）
    // ピノ：腕の絵に肩の肌まで入っていて、腕が回ると肩が角ばった（12/11「ピノの肩がおかしい」）→ 肩の肌は胴に移す（export_rig.py の pino_shoulders）。髪の揺れはちえりと同じ弱さ（「ピノの髪が揺れすぎ」）
    pino: { ...PINO, GESTURES: ARM_GESTURES, SMILE: { eye: 'eye_smile', brow: 'base' }, lively: ARM_LIVELY, hair: { gain: 0.22, damp: 2.4 } },
    // armsBehind：下ろした腕を体の後ろに描く（すずの腕の絵は肩のふくらみまで入っていて、体の前に描くとケープの肩を隠した。12/10 ユーザー「肩の位置がおかしい」）
    suzu: { ...SUZU, MOTIONS: armMoves(26), GESTURES: ARM_GESTURES, SMILE: { eye: 'eye_closed', brow: 'base' }, lively: ARM_LIVELY, armsBehind: true,
      hair: { gain: 0.22, damp: 2.4, braid: true } },   // 髪の揺れはちえりと同じ弱さ（12/10 ユーザー「すずの髪の揺れが強過ぎる」）
    // yawBack：後ろの髪の横ずれ（ほかは頭と逆に -4）。みりりはリボンとツインテールの根元が後ろの髪の層にあり、頭の層の髪とずれないよう頭と同じ 2。yawFront：前の髪の横ずれ（ほかは 5）。みりりは三つ編みが前の髪のすぐ脇にあるので、ずれを小さく 3.5
    milili: { ...MILILI, MOTIONS: armMoves(), GESTURES: ARM_GESTURES, SMILE: { eye: 'eye_smile', brow: 'base' }, lively: ARM_LIVELY, armsBehind: true, yawBack: 2, yawFront: 3.5,
      hair: { gain: 0.22, damp: 2.4 } },
    // めめめ：袖の上は上着の襟の下に入るので、腕は体の後ろ。麿眉は前髪の下に半分隠れる
    mememe: { ...MEMEME, MOTIONS: armMoves(), GESTURES: ARM_GESTURES, SMILE: { eye: 'eye_smile', brow: 'base' }, lively: ARM_LIVELY, armsBehind: true, browUnder: true, yawBack: 0,
      hair: { gain: 0.22, damp: 2.4 } },
    // リクム（12/12）：形はみりりと同じ。ポニーテールの付け根（金の髪留め）が頭のすぐ後ろにあるので、後ろの髪は頭と同じ 2 だけずらす
    rikumu: { ...MILILI, MOTIONS: armMoves(22), GESTURES: ARM_GESTURES, SMILE: { eye: 'eye_smile', brow: 'base' }, lively: ARM_LIVELY, armsBehind: true, yawBack: 2, yawFront: 3.5,
      hair: { gain: 0.22, damp: 2.4 } },
    // ルルン（12/12）：眼帯なし。耳は後ろの髪の層（頭と同じ 2）。しっぽがある（tail：振る中心＝付け根）。腕は動く（めめめと同じ）
    rurun: { ...MEMEME, MOTIONS: armMoves(70, 34, true), GESTURES: ARM_GESTURES, SMILE: { eye: 'eye_smile', brow: 'base' }, lively: ARM_LIVELY, armsBehind: true, sleeveBehind: true, yawBack: 2, yawFront: 3.5, tail: [480, 905],
      hair: { gain: 0.22, damp: 2.4 } },
  };
  for (const [k, c] of Object.entries(CHARS)) {                             // 元からある同じ名前の表情（すずの大笑い）はそのまま
    c.EXPRS = { ...moreExprs(k === 'iori' ? { brow: 'smile' } : k === 'suzu' ? { smile: 'eye_closed', wide: 'eye_open' } : k === 'rurun' ? { wide: 'eye_open', laugh: BIG } : k === 'rikumu' ? { laugh: BIG } : {}), ...c.EXPRS };
    c.FACES = { ...c.FACES, ...(k === 'chieri' ? moreFaces('explain', 'explain') : moreFaces()), ...c.FACES };
    c.BY_FILE = { ...MORE_FILES, ...c.BY_FILE };
    c.lively = new Set([...c.lively, 'ほほえみ', 'わくわく', '得意げ']);
  }
  const TALK = ['mouth_a', 'mouth_i', 'mouth_u', 'mouth_e', 'mouth_o', 'mouth_a', 'mouth_n'];

  async function create(canvas, base = 'img/chieri-rig/', opt = {}) {
    const R = await (await fetch(base + 'rig.json' + VER)).json();
    const CH = CHARS[R.char] || CHARS.chieri, { MOTIONS, EXPRS, FACES, BY_FILE } = CH;
    // 手の形の読み替え（ちえり以外）：relax は軽くにぎった手。open は、元の絵が横向きの平たい手のキャラでは手のひらの絵を使う
    const HANDMAP = !R.char || R.char === 'chieri' ? {} : { relax: 'fist', open: ['milili', 'rikumu', 'rurun'].includes(R.char) ? 'base' : 'palm' };
    const bv = opt.view || R.view || [-88, 0, 1200, 800];   // 胸から上の範囲。ちえり：腕を横に伸ばした手まで入る幅（中心 512）
    const view = [bv[0], bv[1], bv[2], R.size[1] - bv[1]];  // 描くのは足元まで（ゲームでは胸から下は枠の外。跳ねても切れ目が見えない）
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: true, alpha: true, stencil: true, preserveDrawingBuffer: !!opt.keep });
    if (!gl) throw new Error('WebGL が使えません');
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, 'attribute vec2 p;attribute vec2 uv;uniform vec4 vw;varying vec2 v;void main(){v=uv;gl_Position=vec4((p.x-vw.x)/vw.z*2.0-1.0,1.0-(p.y-vw.y)/vw.w*2.0,0.0,1.0);}'));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec2 v;uniform sampler2D t;uniform float a;uniform float cut;void main(){vec4 c=texture2D(t,v);if(c.a<cut)discard;gl_FragColor=c*a;}'));
    gl.linkProgram(prog);
    const LP = gl.getAttribLocation(prog, 'p'), LU = gl.getAttribLocation(prog, 'uv'), UV = gl.getUniformLocation(prog, 'vw'), UA = gl.getUniformLocation(prog, 'a'), UC = gl.getUniformLocation(prog, 'cut');
    // w=1（12/12）：目の絵 1 枚を、ずらす強さの絵（m の赤＝左右・緑＝上下）に合わせて、瞳のまわりだけなめらかにずらす。重ね目がないので継ぎ目が出ない
    // w=0（ルルン）　瞳（12/11）：瞳の絵を少しずらして読み、白目の形（mask）の中だけに描く。頂点は白目だけの目（gaze.base）と同じ
    const progI = gl.createProgram();
    gl.attachShader(progI, sh(gl.VERTEX_SHADER, 'attribute vec2 p;attribute vec2 uv;uniform vec4 vw;varying vec2 v;void main(){v=uv;gl_Position=vec4((p.x-vw.x)/vw.z*2.0-1.0,1.0-(p.y-vw.y)/vw.w*2.0,0.0,1.0);}'));
    gl.attachShader(progI, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec2 v;uniform sampler2D t;uniform sampler2D m;uniform vec2 o;uniform float a;uniform int w;void main(){vec4 k=texture2D(m,v);gl_FragColor=w==1?texture2D(t,v-o*k.rg)*a:texture2D(t,v-o)*k.a*a;}'));
    gl.linkProgram(progI);
    const IP = gl.getAttribLocation(progI, 'p'), IU = gl.getAttribLocation(progI, 'uv'), IV = gl.getUniformLocation(progI, 'vw'), IA = gl.getUniformLocation(progI, 'a'), IO = gl.getUniformLocation(progI, 'o'), IW = gl.getUniformLocation(progI, 'w');
    gl.useProgram(progI); gl.uniform1i(gl.getUniformLocation(progI, 't'), 0); gl.uniform1i(gl.getUniformLocation(progI, 'm'), 1); gl.uniform1i(gl.getUniformLocation(progI, 'w'), 0);

    // 部品＝テクスチャ＋メッシュ（rest：元の位置、out：毎フレーム動かした位置）
    // 画像は全部まとめて読み始める（1枚ずつ待つと、本番では表示までに 10 秒ほどかかった）
    const IM = {}, files = [R.layers, R.face, R.brows, R.glasses ? { g: R.glasses } : {}, ...['L', 'R'].flatMap(k => [{ a: R.arms[k] }, R.hands[k]])].flatMap(o => Object.values(o).map(e => e.file));
    for (const f of files) { IM[f] = img(base + f + VER); IM[f].catch(() => {}); }
    async function part(e, verts, tris) {
      const im = await (IM[e.file] || img(base + e.file + VER));
      const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      if (!verts) { // 格子のメッシュ
        const st = opt.grid || 22, nx = Math.max(1, Math.ceil(e.w / st)), ny = Math.max(1, Math.ceil(e.h / st));
        verts = []; tris = [];
        for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) verts.push([e.x + e.w * i / nx, e.y + e.h * j / ny]);
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; tris.push([a, b, d], [a, d, c]); }
      }
      const n = verts.length, uv = new Float32Array(n * 2), rest = new Float32Array(n * 2);
      verts.forEach(([x, y], i) => { rest[2 * i] = x; rest[2 * i + 1] = y; uv[2 * i] = (x - e.x) / e.w; uv[2 * i + 1] = (y - e.y) / e.h; });
      const idx = new Uint16Array(tris.flat());
      const b = { pos: gl.createBuffer(), uv: gl.createBuffer(), idx: gl.createBuffer() };
      gl.bindBuffer(gl.ARRAY_BUFFER, b.uv); gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.idx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      return { e, tex, b, n, rest, out: new Float32Array(rest), count: idx.length };
    }
    function draw(P, from = 0, to = P.count, alpha = 1) {
      gl.bindBuffer(gl.ARRAY_BUFFER, P.b.pos); gl.bufferData(gl.ARRAY_BUFFER, P.out, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(LP); gl.vertexAttribPointer(LP, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, P.b.uv); gl.enableVertexAttribArray(LU); gl.vertexAttribPointer(LU, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, P.b.idx); gl.bindTexture(gl.TEXTURE_2D, P.tex); gl.uniform1f(UA, alpha);
      gl.drawElements(gl.TRIANGLES, to - from, gl.UNSIGNED_SHORT, from * 2);
    }
    const quad = e => [[e.x, e.y], [e.x + e.w, e.y], [e.x + e.w, e.y + e.h], [e.x, e.y + e.h]];
    const L = {};
    for (const k of ['hair_back', 'body', 'head', 'hair_side', 'hair_front', 'tail']) if (R.layers[k]) L[k] = await part(R.layers[k]);   // tail（しっぽ）はあるキャラだけ（ルルン）
    const F = {}; for (const [k, e] of Object.entries(R.face)) F[k] = await part(e, quad(e), [[0, 1, 2], [0, 2, 3]]);
    const BR = {}; for (const [k, e] of Object.entries(R.brows)) BR[k] = await part(e, quad(e), [[0, 1, 2], [0, 2, 3]]);
    // faceTop：目・顔の絵のうち、前髪の上にはみ出す線（まつ毛など）。前髪の後にもう一度描く（イオリ、12/10 まつ毛が前髪で消えていた）
    const GL = R.glasses ? await part(R.glasses, quad(R.glasses), [[0, 1, 2], [0, 2, 3]]) : null;   // メガネ（すず）
    let G = null;                                                          // 視線：白目だけの目・瞳・白目の形（rig.json の gaze。ないキャラは今まで通り）
    if (R.gaze?.warp && opt.gaze !== false) {
      const e = R.face.eye_open, m = await part(R.gaze.warp, quad(R.gaze.warp), [[0, 1, 2], [0, 2, 3]]);
      G = { base: F.eye_open, iris: F.eye_open.tex, mask: m.tex, room: R.gaze.room, w: e.w, h: e.h, warp: 1 };
    } else if (R.gaze && opt.gaze !== false) {
      const q = e => [[0, 1, 2], [0, 2, 3]];
      const [gb, gi, gm] = await Promise.all(['base', 'iris', 'mask'].map(k => part(R.gaze[k], quad(R.gaze[k]), q())));
      G = { base: gb, iris: gi.tex, mask: gm.tex, room: R.gaze.room || [4, 2.5], w: R.gaze.base.w, h: R.gaze.base.h };
    }
    function drawIris(alpha) {
      const P = G.base;
      gl.useProgram(progI); gl.uniform4f(IV, ...view); gl.uniform1f(IA, alpha); gl.uniform1i(IW, G.warp || 0);
      gl.uniform2f(IO, gaze.x.x * G.room[0] / G.w, gaze.y.x * G.room[1] / G.h);
      gl.bindBuffer(gl.ARRAY_BUFFER, P.b.pos); gl.bufferData(gl.ARRAY_BUFFER, P.out, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(IP); gl.vertexAttribPointer(IP, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, P.b.uv); gl.enableVertexAttribArray(IU); gl.vertexAttribPointer(IU, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, P.b.idx);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, G.mask); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, G.iris);
      gl.drawElements(gl.TRIANGLES, P.count, gl.UNSIGNED_SHORT, 0);
      gl.useProgram(prog);
    }
    // 目を描く：開いた目なら、白目だけの目＋動く瞳
    const drawEye = (P, alpha = 1) => { if (G && P === F.eye_open) { if (!G.warp) draw(G.base, 0, G.base.count, alpha); drawIris(alpha); } else draw(P, 0, P.count, alpha); };
    const FT = {}; for (const [k, e] of Object.entries(R.faceTop || {})) FT[k] = await part(e, quad(e), [[0, 1, 2], [0, 2, 3]]);
    const arm = {}, REST = {};
    for (const s of ['L', 'R']) {
      const a = R.arms[s], bn = a.bone, out = s === 'L' ? -1 : 1;
      const ang = (p, q) => Math.atan2(out * (q[0] - p[0]), q[1] - p[1]) / DEG;
      const A = arm[s] = { out, S: bn.S, E0: bn.E, W0: bn.W, w: a.weights, P: await part(a, a.verts, a.tris), front: a.front_from * 3,
        lu: Math.hypot(bn.E[0] - bn.S[0], bn.E[1] - bn.S[1]), lf: Math.hypot(bn.W[0] - bn.E[0], bn.W[1] - bn.E[1]),
        u0: ang(bn.S, bn.E), f0: ang(bn.E, bn.W), u: { x: 0, v: 0 }, f: { x: 0, v: 0 }, h: { x: 0, v: 0 }, ul: { x: 1, v: 0 }, fl: { x: 1, v: 0 }, hands: {}, hand: 'base',
        axU: [(bn.E[0] - bn.S[0]), (bn.E[1] - bn.S[1])], axF: [(bn.W[0] - bn.E[0]), (bn.W[1] - bn.E[1])] };
      for (const k of ['axU', 'axF']) { const v = A[k], l = Math.hypot(v[0], v[1]); A[k] = [v[0] / l, v[1] / l]; }
      for (const [k, e] of Object.entries(R.hands[s])) A.hands[k] = await part(e, quad(e), [[0, 1, 2], [0, 2, 3]]);
      REST[s] = { u: A.u0, f: A.f0 }; A.u.x = A.u0 - 6; A.f.x = A.f0 - 8;
    }

    // ─ 状態 ─
    // lively：大きく動く（動きを減らす設定では false）。face：今の表情名（身振りを入れ替えてよいか決める）
    // 髪の揺れの強さ（HG）と収まりの速さ（HD）。キャラの表の hair で替える
    const HG = opt.hair?.gain ?? CH.hair?.gain ?? 1, HD = opt.hair?.damp ?? CH.hair?.damp ?? 1, BRAID = !!CH.hair?.braid;
    // 髪の鎖（12/11）：根元から毛先までを CN 個の点の鎖にし、各点が一つ上の点をばねで追う。根元の動きが遅れて毛先へ伝わり、
    // 毛先がしなる（前は高さごとに決まった波を足していて、強くすると不自然だった）。opt.hair.chain === false で前のやり方（比べるページ用）
    const CHAIN = opt.hair?.chain ?? true, CN = 7;
    const chains = ['L', 'R', 'L2', 'R2'].map((k, j) => ({ k, ph: j * 1.3, x: new Float32Array(CN), v: new Float32Array(CN) }));
    const CHI = { L: chains[0], R: chains[1], L2: chains[2], R2: chains[3] };
    function stepChains(dt) {
      for (const c of chains) {
        const root = sp['hair' + c.k].x, w = 0.35 * st.wind;
        c.x[0] = root + w * (Math.sin(t * 1.45 + c.ph) + 0.45 * Math.sin(t * 2.6 + c.ph * 1.7));   // 根元：頭の動き＋風
        for (let n = 0; n < 2; n++) {                                          // 2回に分けて安定させる
          const h = dt / 2;
          for (let i = 1; i < CN; i++) {
            const a = 70 * (c.x[i - 1] - c.x[i]) - 5 * HD * c.v[i];       // 少しだけ行き過ぎて戻る（しなり）
            c.v[i] += a * h; c.x[i] += c.v[i] * h;
          }
        }
      }
    }
    const chainAt = (c, u) => { const f = Math.min(CN - 1, Math.max(0, u * (CN - 1))), i = Math.min(CN - 2, Math.floor(f)), r = f - i; return c.x[i] * (1 - r) + c.x[i + 1] * r; };   // opt.hair：比べるページ用
    const st = { motion: 'idle', chin: 0, talking: false, wind: 0.4, lively: true, face: '', ...CH.start };
    const sp = { tilt: { x: st.tilt, v: 0 }, yaw: { x: 0, v: 0 }, nod: { x: 0, v: 0 }, hairL: { x: 0, v: 0 }, hairR: { x: 0, v: 0 }, hairL2: { x: 0, v: 0 }, hairR2: { x: 0, v: 0 }, front: { x: 0, v: 0 } };
    let blinkAt = 1.5, blinkT = -1, mouthT = 0, mouthI = 0, yawGoal = 0, yawAt = 2, nodKick = 0;
    // 身振りの入れ替え（beat）・体の弾み（bob）・目を閉じて笑う（smileUntil）
    let beatAt = 0, beat = null, smileUntil = 0, wasTalking = false;
    // 目を閉じて笑う（^^）とまばたきを重ねない：まばたきの途中・直後（0.5 秒）と、前の笑いから 2 秒は笑わない
    let smileNext = 0, blinkEnd = -1, eyeWant = null, viaT = 0;
    const SHUT = /closed|smile|wink/;
    const smileFor = d => { if (blinkT >= 0 || t < blinkEnd + 0.5 || t < smileNext) return; smileUntil = t + d; smileNext = smileUntil + 2; };
    // 目の切り替え（12/11）：前の目の上に新しい目を薄く重ねていき、パッと替わらないようにする。
    // eA：前の目、eB：新しい目、eK：重ねる濃さ（0→1）、eS：1までの秒数（まばたきは短く、表情の切り替えは長め）
    let eA = null, eB = null, eK = 1, eS = 0.04;
    // 視線：ときどき別の所へさっと目を動かす（gazeAt）。頭の向き（yawGoal）にも少しつられる。-1〜1
    const gaze = { x: { x: 0, v: 0 }, y: { x: 0, v: 0 } }; let gazeAt = 1, gazeGoal = [0, 0];
    const bob = { x: 0, v: 0 };
    const kick = (v, nod = 1) => { bob.v += v; nodKick = Math.max(nodKick, nod); };
    const [NX, NY] = R.neck, [F0, F1] = R.fade;

    function bodyDy(y, br) { return -br * smooth(860, 470, y); }              // 呼吸：胸から上が上がる（腰は動かない）
    function headXf(x, y, H) {                                              // 首の付け根を中心に回す
      const dx = x - NX, dy = y - NY;
      return [NX + H.c * dx - H.s * dy + H.tx, NY + H.s * dx + H.c * dy + H.ty];
    }
    function rigid(P, H, ox = 0, oy = 0) { const r = P.rest, o = P.out; for (let i = 0; i < P.n; i++) { const q = headXf(r[2 * i] + ox, r[2 * i + 1] + oy, H); o[2 * i] = q[0]; o[2 * i + 1] = q[1]; } }
    // 髪は束（x の位置）ごとに、揺れの速さ・遅れ・大きさを変える（全部が同じ動きだと不自然だった）。lp：層ごとのずれ
    function hair(P, H, t, br, k, yawOff, lp = 0) {                                  // 上は頭につき、下は肩に残ってなびく
      const r = P.rest, o = P.out;
      for (let i = 0; i < P.n; i++) {
        const x = r[2 * i], y = r[2 * i + 1], w = 1 - smooth(F0, F1, y);
        const q = headXf(x + yawOff * w, y, H);
        let X = x + (q[0] - x) * w, Y = y + (q[1] - y) * w + bodyDy(y, br) * (1 - w);
        const amp = Math.pow(smooth(380, 800, y), 1.5) * k * HG;               // 毛先ほど大きく（HG：キャラごとの揺れの強さ）
        const L0 = x < NX, d = BRAID ? 1 : Math.min(1, Math.abs(x - NX) / 260);            // d：0 内側〜1 外側
        const side = L0 ? sp.hairL.x * (1 - d) + sp.hairL2.x * d : sp.hairR.x * (1 - d) + sp.hairR2.x * d;
        // BRAID（すずの三つ編み）：束ごと・高さごとに波打たせず、左右それぞれ一本の房として振り子のように揺らす（12/10「髪の変形が多すぎ」）
        const ph = BRAID ? (L0 ? 0 : 1.7) : x * 0.031 + lp + (L0 ? 0 : 1.7), g = BRAID ? 1 : 0.75 + 0.25 * Math.sin(x * 0.047 + lp * 2.3);
        const wv = BRAID ? Math.sin(t * 1.45 + ph) : Math.sin(t * (1.45 + 0.25 * Math.sin(x * 0.013 + lp)) - y * 0.012 + ph) + 0.45 * Math.sin(t * 2.6 - y * 0.02 + ph * 1.7);
        if (CHAIN) {                                                           // 鎖：高さで鎖の位置を決め、内側・外側の束をまぜる
          const u = (y - 380) / Math.max(1, P.e.y + P.e.h - 380), lean = L0 ? CHI.L : CHI.R, lean2 = L0 ? CHI.L2 : CHI.R2;
          X += amp * g * (chainAt(lean, u) * (1 - d) + chainAt(lean2, u) * d);
        } else X += amp * g * (side + 0.35 * st.wind * wv);
        Y += amp * 0.15 * Math.abs(side);
        o[2 * i] = X; o[2 * i + 1] = Y;
      }
    }
    const dirOf = (a, deg) => [a.out * Math.sin(deg * DEG), Math.cos(deg * DEG)];
    function poseArm(a, br) {
      const sy = bodyDy(a.S[1], br), S = [a.S[0], a.S[1] + sy];
      // 画面上の回転（ひじを何度曲げても続いた値になるよう、atan2 を使わず角度の差から出す）
      const ru = -a.out * (a.u.x - a.u0) * DEG, rf = -a.out * (a.f.x - a.f0) * DEG, rh = rf - a.out * a.h.x * DEG;
      const du = dirOf(a, a.u.x), df = dirOf(a, a.f.x);
      // ul・fl：上腕・前腕の見かけの長さ（1 未満＝手前へ出した腕。骨の向きにだけ縮める）
      const lu = a.lu * a.ul.x, lf = a.lf * a.fl.x;
      const E = [S[0] + du[0] * lu, S[1] + du[1] * lu], W = [E[0] + df[0] * lf, E[1] + df[1] * lf];
      const P = a.P, r = P.rest, o = P.out, su = a.ul.x - 1, sf = a.fl.x - 1;
      // 関節のまわりは「位置」ではなく「角度」を混ぜる。位置を混ぜると、曲げるほどひじが細くつぶれる（12/12 ユーザー「太さが細くなりすぎ」。
      // ベクターアバターの仕様も、腕はどの角度でも同じ太さの筒）。ひじ（E）・手首（W）を中心に、骨の間を少しずつ回す
      for (let i = 0; i < P.n; i++) {
        const x = r[2 * i], y = r[2 * i + 1], w = a.w[i], w123 = w[1] + w[2] + w[3];
        let X = x, Y = y + bodyDy(y, br);
        if (w123 > 0.001) {
          const e = (w[2] + w[3]) / w123, g = w[3] / w123;
          const turn = (c0, c1, rr, au, af) => { let dx = x - c0[0], dy = y - c0[1];
            if (su && au) { const al = (dx * a.axU[0] + dy * a.axU[1]) * su * au; dx += al * a.axU[0]; dy += al * a.axU[1]; }
            if (sf && af) { const al = (dx * a.axF[0] + dy * a.axF[1]) * sf * af; dx += al * a.axF[0]; dy += al * a.axF[1]; }
            const cs = Math.cos(rr), sn = Math.sin(rr); return [c1[0] + cs * dx - sn * dy, c1[1] + sn * dx + cs * dy]; };
          let q = turn(a.E0, E, ru + (rf - ru) * e, 1 - e, e);
          if (g > 0.02) { const q2 = turn(a.W0, W, rf + (rh - rf) * g, 0, 1 - g), m = Math.min(1, g * 3); q = [q[0] + (q2[0] - q[0]) * m, q[1] + (q2[1] - q[1]) * m]; }
          X = w[0] * X + w123 * q[0]; Y = w[0] * Y + w123 * q[1];
        }
        o[2 * i] = X; o[2 * i + 1] = Y;
      }
      const hd = a.hands[a.hand] || a.hands.base;
      if (hd) { const c0 = a.W0, c1 = W, rr = rh, cs = Math.cos(rr), sn = Math.sin(rr), q = hd.rest, o2 = hd.out;
        for (let i = 0; i < 4; i++) { const dx = q[2 * i] - c0[0], dy = q[2 * i + 1] - c0[1]; o2[2 * i] = c1[0] + cs * dx - sn * dy; o2[2 * i + 1] = c1[1] + sn * dx + cs * dy; } }
      return hd;
    }

    let t = 0, last = 0, raf = 0, gestAt = 0, moNow = '', moAt = 0;
    function frame(now) {
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016); last = now; t += dt;
      // 頭：傾き＋ゆっくりしたゆれ、ときどき左右を向く（擬似的な奥行き）、うなずき
      const live = st.talking && st.lively;
      // 話している間：ときどき身振りを替え、そのたびに体が弾んで頭が振れる。目を閉じて笑うことも
      if (st.talking && !wasTalking) { beatAt = t + 0.8 + Math.random() * 0.5; gestAt = t + 2 + Math.random(); }
      if (!st.talking) beat = null;
      wasTalking = st.talking;
      if (live && t > beatAt) {
        beatAt = t + 1.0 + Math.random() * 0.9;
        if (CH.lively.has(st.face) && CH.GESTURES.length && t > gestAt) { gestAt = t + 2.2 + Math.random() * 1.4; const g = CH.GESTURES.filter(x => x !== beat); beat = g[Math.floor(Math.random() * g.length)]; }
        kick(-150 - Math.random() * 90); yawGoal = (Math.random() - 0.5) * 2.4; yawAt = t + 1 + Math.random();
        if (Math.random() < 0.4) smileFor(0.6 + Math.random() * 0.5);
      }
      if (t > yawAt) { yawGoal = (Math.random() - 0.5) * (live ? 2.4 : 1.6); yawAt = t + (live ? 0.9 + Math.random() * 1.2 : 2.5 + Math.random() * 3); }
      if (st.talking && Math.random() < dt * 0.8) nodKick = 1;
      spring(bob, 0, dt, 120, 9);
      // 話している間は頭を大きめに左右へ揺らす
      const sway = live ? 4.5 * Math.sin(t * 2.4) + 2 * Math.sin(t * 4.1) : 0;
      spring(sp.tilt, st.tilt + sway + 1.6 * Math.sin(t * 0.8) + 0.6 * Math.sin(t * 1.9), dt, 30, 7);
      spring(sp.yaw, yawGoal, dt, 18, 6);
      spring(sp.nod, nodKick * 6 + st.chin, dt, 60, 9); nodKick = Math.max(0, nodKick - dt * 8);
      // 髪：頭の傾きの速さで反対へ振れ、ばねで戻る（遅れてついてくる）
      // HD：戻る力の減衰の倍率（大きいほど揺れがすぐ収まる）
      const push = -sp.tilt.v * 0.06 - sp.yaw.v * 0.25;
      spring(sp.hairL, 0, dt, 9, 2.2 * HD); sp.hairL.v += push * 1.0;
      spring(sp.hairR, 0, dt, 10, 2.4 * HD); sp.hairR.v += push * 0.9;
      spring(sp.hairL2, 0, dt, 6, 1.6 * HD); sp.hairL2.v += push * 1.25;       // 外側の束：ゆっくり大きく遅れる
      spring(sp.hairR2, 0, dt, 6.5, 1.7 * HD); sp.hairR2.v += push * 1.15;
      spring(sp.front, -sp.tilt.x * 0.15, dt, 40, 6);
      if (CHAIN) stepChains(dt);
      const br = 3.2 * (0.5 - 0.5 * Math.cos(t * 2 * Math.PI / 3.4)) - bob.x;  // 呼吸 3.4 秒＋弾み（腰は動かないので、下の切れ目は見えない）
      const th = sp.tilt.x * DEG, H = { c: Math.cos(th), s: Math.sin(th), tx: 0, ty: bodyDy(NY, br) + sp.nod.x * 0.4 };
      const yw = sp.yaw.x;                                                  // -1〜1：顔の部品ほど大きくずらす
      // 腕
      const moName = beat || (st.talking && st.say) || st.motion, mo = MOTIONS[moName] || MOTIONS.idle;
      if (moName !== moNow) { moNow = moName; moAt = t; }
      // side：'R'（舞台の右に立つ）なら左右を入れ替え、片手の身振りを舞台の中央側の手でする（外側の手は枠の外に出る）
      const flip = st.side === 'R';
      for (const s of ['L', 'R']) { const tg = mo[flip ? (s === 'L' ? 'R' : 'L') : s](t - moAt, REST[s], t), a = arm[s]; const want = HANDMAP[tg.hand] || tg.hand, hw = a.hands[want] ? want : 'base'; if (hw !== a.hand && (Math.abs(a.f.v) > 60 || Math.abs(a.f.x - tg.f) < 25)) a.hand = hw; a.mid = !!tg.mid || (a.mid && (Math.abs(a.u.x - tg.u) > 9 || Math.abs(a.f.x - tg.f) > 12));
        a.over = !!tg.over || (a.over && (Math.abs(a.u.x - tg.u) > 9 || Math.abs(a.f.x - tg.f) > 12)); a.handTop = !!tg.handTop;
        spring(a.u, tg.u, dt, 90, 13); spring(a.f, tg.f, dt, 70, 10); spring(a.h, tg.h, dt, 120, 14);
        spring(a.ul, tg.ul || 1, dt, 90, 13); spring(a.fl, tg.fl || 1, dt, 70, 10); }
      // まばたき・口
      let ex = EXPRS[st.expr] || Object.values(EXPRS)[0];
      if (t < smileUntil && ex.blink && ex.brow === 'base' && ex.eye !== 'eye_surprise' && ex.eye !== 'eye_trouble') ex = { ...ex, ...CH.SMILE, blink: false };
      // 目の順番：開く ⇄ 閉じて笑う・閉じる は、必ず半目を通す（開いた目と閉じた目の線が重なって見えた）。
      // 閉じている間と、開いてから 1 秒はまばたきしない（^^ → まばたきの閉じ目 → 開く、と二度閉じになった）
      const shut = SHUT.test(ex.eye || '');
      if (ex.eye !== eyeWant) {
        if (ex.eye && eyeWant && (shut || SHUT.test(eyeWant))) { viaT = 0.06; blinkT = -1; }
        if (!shut) blinkAt = Math.max(blinkAt, t + 1);
        eyeWant = ex.eye;
      }
      if (shut) { blinkT = -1; blinkAt = Math.max(blinkAt, t + 1); }
      else if (t > blinkAt) { blinkT = 0; blinkAt = t + 2.2 + Math.random() * 3.5 + (Math.random() < 0.15 ? -1.8 : 0); }
      let eye = ex.eye;
      if (viaT > 0) { viaT -= dt; if (eye) eye = 'eye_half'; }
      else if (blinkT >= 0) { blinkT += dt; if (ex.blink) eye = blinkT < 0.05 ? 'eye_half' : blinkT < 0.12 ? 'eye_closed' : blinkT < 0.17 ? 'eye_half' : eye; if (blinkT > 0.17) { blinkT = -1; blinkEnd = t; } }
      if (eye !== eB) {
        const blinky = /half|closed/.test(eye + '|' + eB);
        eA = eK < 0.5 ? eA : eB; eB = eye; eK = eA ? 0 : 1; eS = blinky ? 0.035 : 0.12;
      }
      eK = Math.min(1, eK + dt / eS);
      if (t > gazeAt) {
        const r = Math.random(), talk = st.talking;
        gazeGoal = r < (talk ? 0.6 : 0.35) ? [0, 0] : [(Math.random() * 2 - 1) * (talk ? 0.5 : 1), (Math.random() * 2 - 1) * 0.6];
        gazeAt = t + (talk ? 0.6 + Math.random() * 1.2 : 0.8 + Math.random() * 2.2);
      }
      const gx = Math.max(-1, Math.min(1, gazeGoal[0] + yawGoal * 0.25));
      { const f = Math.min(1, dt * 22); gaze.x.x += (gx - gaze.x.x) * f; gaze.y.x += (gazeGoal[1] - gaze.y.x) * f; }   // さっと動いて止まる
      let mouth = ex.mouth;
      if (st.talking) { mouthT -= dt; if (mouthT <= 0) { mouthI = (mouthI + 1 + Math.floor(Math.random() * 3)) % TALK.length; mouthT = 0.07 + Math.random() * 0.07; } mouth = TALK[mouthI]; }

      // 位置を計算
      const bp = L.body, r = bp.rest, o = bp.out;
      for (let i = 0; i < bp.n; i++) { o[2 * i] = r[2 * i]; o[2 * i + 1] = r[2 * i + 1] + bodyDy(r[2 * i + 1], br); }
      if (BRAID) hair(L.hair_back, H, t, br, 16, yw * 3, 2.1);              // 後ろ髪も横髪と同じ動き（別々に動くと後ろ髪の縁が二重に見えた）
      else hair(L.hair_back, H, t, br, 12, yw * (CH.yawBack ?? -4), 0.9);
      if (L.tail) {                                                        // しっぽ：付け根を中心にゆっくり振る。先ほど大きく、少し遅れて動く
        const P = L.tail, rr = P.rest, oo = P.out, [px, py] = CH.tail;
        for (let i = 0; i < P.n; i++) {
          const dx = rr[2 * i] - px, dy = rr[2 * i + 1] - py, k = Math.min(1, Math.hypot(dx, dy) / 480);
          const a = (4.5 * Math.sin(t * 1.5 - k * 1.1) + 1.2 * Math.sin(t * 3.1 - k * 1.6) - sp.tilt.x * 0.25) * k * DEG, c = Math.cos(a), s = Math.sin(a);
          oo[2 * i] = px + c * dx - s * dy; oo[2 * i + 1] = py + s * dx + c * dy;
        }
      }
      rigid(L.head, H, yw * 2, sp.nod.x * 0.2);
      if (GL) rigid(GL, H, yw * 7, sp.nod.x * 0.6);                        // メガネは目と同じ動き（驚く・困るの絵にもメガネが入っていて、ずれると二重に見える）
      hair(L.hair_side, H, t, br, 16, yw * 3, 2.1);
      rigid(L.hair_front, H, yw * (CH.yawFront ?? 5), sp.nod.x * 0.1);
      { const P = L.hair_front, rr = P.rest, oo = P.out;                     // 前髪の毛先も少し揺らす
        for (let i = 0; i < P.n; i++) oo[2 * i] += sp.front.x * smooth(150, 360, rr[2 * i + 1]) * 3; }
      // patch：目・口をまとめた絵。話す時は口のまわりを素の肌に戻した絵（_nm）に口パクの口を重ねる
      const Fp = ex.patch ? F[ex.patch + (st.talking ? '_nm' : '')] : null;
      const Fe = Fp ? null : F[eye], Fm = Fp && !st.talking ? null : F[mouth], Bw = ex.patch && !ex.brow ? BR[ex.patch] || null : ex.brow === null ? null : BR[ex.brow] || BR.base;
      const Te = ex.patch ? FT[ex.patch] : FT[eye];                        // 前髪の上に描き直すまつ毛（目の絵と同じ動き）
      const fade = !Fp && eK < 1 && eA && eA !== eye, Fe0 = fade ? F[eA] : null, Te0 = fade ? FT[eA] : null;
      if (G && !G.warp && (Fe === F.eye_open || Fe0 === F.eye_open)) rigid(G.base, H, yw * 7, sp.nod.x * 0.6);
      for (const [P, k, n] of [[Fp, 7, 0.6], [Fe0, 7, 0.6], [Te0, 7, 0.6], [Fe, 7, 0.6], [Te, 7, 0.6], [Fm, 6.5, 0.7], [Bw, 6, 0.5]]) if (P) rigid(P, H, yw * k, sp.nod.x * n);
      if (ex.grow && Fm && Fm === F[ex.mouth]) { const o = Fm.out, cx = (o[0] + o[2] + o[4] + o[6]) / 4, cy = (o[1] + o[3] + o[5] + o[7]) / 4; for (let i = 0; i < 8; i += 2) { o[i] = cx + (o[i] - cx) * ex.grow; o[i + 1] = cy + (o[i + 1] - cy) * ex.grow; } }   // 口を少し大きく（大笑い）
      const hL = poseArm(arm.L, br), hR = poseArm(arm.R, br);

      // 描く
      const dpr = Math.min(2, window.devicePixelRatio || 1), W = Math.round(canvas.clientWidth * dpr), Hh = Math.round(canvas.clientHeight * dpr);
      if (!W || !Hh) { raf = requestAnimationFrame(frame); return; }
      if (canvas.width !== W || canvas.height !== Hh) { canvas.width = W; canvas.height = Hh; }
      gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.useProgram(prog); gl.uniform4f(UV, ...view);
      // 腕：下ろした腕・横や上へ上げた腕は、髪と顔の後ろ（12/12 ユーザー「手を上げると髪の毛の上に表示される」。仕様 motion-rules R10 も肩の後ろ）。
      // 胸の前に出した腕（mid）は体の前・髪の後ろ。あごに手を当てる時だけ（over）顔の前に描く
      const hands = { L: hL, R: hR };
      // sleeveBehind（ルルン）：腕を前に出しても、袖（ひじまで）は体の後ろ。肩ひもが袖に隠れないよう、体のある所には袖を描かない（stencil）
      const sleeves = sides => { for (const s of sides) draw(arm[s].P, 0, arm[s].front); };
      const outsideBody = fn => {
        gl.enable(gl.STENCIL_TEST); gl.clear(gl.STENCIL_BUFFER_BIT); gl.colorMask(false, false, false, false);
        gl.stencilFunc(gl.ALWAYS, 1, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE); gl.uniform1f(UC, 0.5); draw(L.body); gl.uniform1f(UC, 0);
        gl.colorMask(true, true, true, true); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); fn(); gl.disable(gl.STENCIL_TEST);
      };
      const arms = (sides, front) => { if (front && CH.sleeveBehind && sides.length) outsideBody(() => sleeves(sides)); else sleeves(sides);
        for (const s of sides) { const h = hands[s], top = arm[s].handTop;   // handTop：手を袖口の上に描く（手の絵にも袖口がある）
          if (h && !top) draw(h); draw(arm[s].P, arm[s].front, arm[s].P.count); if (h && top) draw(h); } };
      const low = ['L', 'R'].filter(s => !arm[s].over), under = CH.armsBehind ? low.filter(s => !arm[s].mid) : low, mid = CH.armsBehind ? low.filter(s => arm[s].mid) : [], over = ['L', 'R'].filter(s => arm[s].over);
      if (L.tail) draw(L.tail);
      if (CH.armsBehind) { draw(L.hair_back); arms(under); if (CH.sleeveBehind) sleeves([...mid, ...over]); draw(L.body); arms(mid, true); } else { draw(L.hair_back); draw(L.body); arms(under); }
      // 目：前の目をそのまま描き、その上に新しい目を eK の濃さで重ねる
      const ek = Fe0 ? eK * eK * (3 - 2 * eK) : 1;
      draw(L.head); if (Bw && CH.browUnder) draw(Bw); if (Fp) draw(Fp); if (Fe0) drawEye(Fe0); if (Fe) drawEye(Fe, ek); if (Fm) draw(Fm);
      draw(L.hair_side); draw(L.hair_front); if (Te0) draw(Te0, 0, Te0.count, 1 - ek); if (Te) draw(Te, 0, Te.count, Te0 ? ek : 1); if (Bw && !CH.browUnder) draw(Bw); if (GL) draw(GL); arms(over, true);
      raf = requestAnimationFrame(frame);
    }
    const api = {
      get eyeFade() { return { from: eA, to: eB, k: eK }; },          // 確かめる用（目の切り替えの途中か）
      char: R.char || 'chieri', imgW: R.img_w || 744, fullW: R.full_w || R.img_w || 744, bustH: bv[3], FACES, BY_FILE, view, MOTION_DEFS: MOTIONS, MOTIONS: Object.keys(MOTIONS), EXPRS: Object.keys(EXPRS), state: st,
      set(o) { if (o.file && BY_FILE[o.file]) o = { ...o, face: BY_FILE[o.file] }; delete o.file;
        if (o.face && FACES[o.face]) { if (o.face !== st.face) beat = null; Object.assign(st, { chin: 0, motion: 'idle', say: '' }, FACES[o.face]); st.face = o.face; }
        const { face, ...rest } = o; Object.assign(st, rest); if (o.talking) { nodKick = 1; if (st.lively) kick(-120); } return api; },
      // 聞き手の反応：うなずく。ときどき目を閉じて笑う
      react() { if (!raf) return api; kick(st.lively ? -80 : 0); if (st.lively && Math.random() < 0.45) smileFor(0.7 + Math.random() * 0.5); return api; },
      start() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } return api; },
      stop() { cancelAnimationFrame(raf); raf = 0; return api; },
    };
    return api.start();
  }
  window.ChieriLive = { create, CHARS: Object.keys(CHARS) };
})();
