export function getAuth(app){return {app}}
export async function signInAnonymously(){let u=localStorage.getItem('fakeuid');if(!u){u='u'+Math.random().toString(36).slice(2);localStorage.setItem('fakeuid',u)}return {user:{uid:u}}}
