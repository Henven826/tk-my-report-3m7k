import fs from 'node:fs'
import {seal,unseal} from './box.mjs'
import {feishu,mergeRows,overview} from './desk.mjs'
export async function publish(env,read,write){
 const state=await read()
 if(state.connection!==env.CONNECTION){state.connection=env.CONNECTION;delete state.oauth}
 const pack=state.pack, data=JSON.parse(pack.records.rakan1real)
 const db={
 async get(){return state.oauth?{value:state.oauth}:null},
 async put(_,value){state.oauth=value;await write(state);return true}
 }
 const response=await feishu(env,db)
 if(!response.ok)throw Error('Feishu authorization or read failed')
 const {rows}=await response.json()
 if(!rows.some(r=>r.fields['达人ID']&&r.fields['开发进度']))throw Error('Invalid view')
 const d=mergeRows(rows,data,JSON.parse(pack.records['rakanV2.real.parents']||'{}'))
 if(!d[3].some(s=>s[0].startsWith('FSR-')&&!s[7].includes('【暂停催更】')))throw Error('No valid shipments')
 pack.records.rakan1real=JSON.stringify(d)
 const html=await (await overview({DATA:{get:async()=>({pack,synced:Date.now()})}})).text()
 if(!html.includes('寄样与物流')||[env.FEISHU_APP_SECRET,env.FEISHU_REFRESH_TOKEN,state.oauth?.access,state.oauth?.refresh,env.STATE_KEY].some(t=>t&&html.includes(t)))throw Error('Output validation failed')
 await write(state)
 return html
}
async function main(){
 const env=process.env,endpoint='https://api.github.com/repos/'+env.GITHUB_REPOSITORY+'/contents/data.enc'
 const headers={Authorization:'Bearer '+env.GITHUB_TOKEN,Accept:'application/vnd.github+json'}
 let sha
 async function read(){
 const r=await fetch(endpoint+'?ref=storage',{headers,redirect:'error'})
 if(!r.ok)throw Error('Read state')
 const obj=await r.json();sha=obj.sha
 let raw=obj.content?Buffer.from(obj.content,'base64').toString():null
 if(!raw){const rawRes=await fetch(endpoint+'?ref='+encodeURIComponent('storage'),{headers:{...headers,Accept:'application/vnd.github.raw+json'},redirect:'error'});if(!rawRes.ok)throw Error('Read large state');raw=await rawRes.text()}
 return unseal(raw,env.STATE_KEY)
 }
 async function write(state){
 const content=Buffer.from(seal(state,env.STATE_KEY)).toString('base64')
 const result=await fetch(endpoint,{method:'PUT',headers:{...headers,'Content-Type':'application/json'},redirect:'error',body:JSON.stringify({branch:'storage',message:'Save encrypted sync state',sha,content})})
 if(!result.ok)throw Error('Concurrent update or storage failure')
 sha=(await result.json()).content.sha
 }
 let html
 if(!env.CONNECTION&&!env.FEISHU_REFRESH_TOKEN){
   const {pack}=await read()
   html=(await (await overview({DATA:{get:async()=>({pack})}})).text()).replace('每日 18:00 计划同步 · 上次成功 等待首次同步','历史周报 · 飞书待连接').replace('云端累计记录','归档数据').replaceAll('>0</strong>','>—</strong>')
 }else html=await publish(env,read,write)
 fs.mkdirSync('public',{recursive:true});fs.writeFileSync('public/index.html',html)
}
if(process.env.GITHUB_ACTIONS==='true')main().catch(()=>{console.error('Sync failed. Check Feishu authorization, table fields and storage branch. Prior site retained.');process.exitCode=1})


