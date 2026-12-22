import fs from 'node:fs'
import {seal,unseal} from './box.mjs'
import {feishu,mergeRows,overview} from './desk.mjs'
import {privateDecrypt,createDecipheriv,createHash} from 'node:crypto'
export function editCode(state,input,privateKey){
 const packet=Buffer.from(input,'base64')
 if(packet.length>16000||packet.length<413)throw Error('Invalid change')
 const key=privateDecrypt({key:Buffer.from(privateKey,'base64'),type:'pkcs8',format:'der',oaepHash:'sha256'},packet.subarray(0,384))
 const cipher=createDecipheriv('aes-256-gcm',key,packet.subarray(384,396))
 cipher.setAuthTag(packet.subarray(-16))
 const {id,prev,values,issued}=JSON.parse(Buffer.concat([cipher.update(packet.subarray(396,-16)),cipher.final()]))
 const d=JSON.parse(state.pack.records.rakan1real),r=d[6].find(x=>x[0]===id)
 if(!r||!Array.isArray(values)||values.length!==5||!values.every(x=>typeof x==='string'&&x===x.trim()&&x.length<=2000)||!Number.isFinite(issued)||Math.abs(Date.now()-issued)>86400000)throw Error('Invalid or expired change')
 if(createHash('sha256').update(JSON.stringify(r)).digest('hex')!==prev){
 if(JSON.stringify(r.slice(2,7))===JSON.stringify(values))return
 console.error('::error::另一台设备已保存修改。请刷新工作台，重新编辑。');throw Error('Conflict')
 }
 const [product,url,code,until,note]=values
 if(!/^#[A-Za-z0-9+/_=-]{40,}$/.test(code)||url&&(!/^https?:\/\/[^\s]+$/i.test(url)||!URL.canParse(url))||until&&(!/^\d{4}-\d{2}-\d{2}$/.test(until)||new Date(until).toISOString().slice(0,10)!==until))throw Error('Invalid fields')
 if(d[6].some(x=>x!==r&&(x[4]===code||url&&x[3]===url))||d[4].some(x=>x[7]===code||url&&x[2]===url&&x[7]))throw Error('Duplicate')
 r.splice(2,5,product,url,code,until,note)
 state.pack.records.rakan1real=JSON.stringify(d)
}

export function mergeCodes(d,entries){
 const norm=x=>String(x).trim().replace(/^@/,'').toLowerCase()
 const seen=new Set([...d[6].map(a=>a[4]),...d[4].map(a=>a[7])].filter(Boolean).map(v=>v.trim()))
 for(const r of entries){
 if(!Array.isArray(r)||r.length!==7||!r[1]||!/^#[^\s]{40,}$/.test(r[4]))throw Error('Invalid authorization row')
 if(seen.has(r[4].trim()))continue
 let samples=d[3].filter(s=>norm(s[1])===norm(r[1])&&(!r[2]||s[2]===r[2])&&!String(s[7]).includes('【暂停催更】'))
 let stores=new Set(samples.map(s=>s[9]))
 if(stores.size!==1||!['一店','二店'].includes(samples[0][9])||d[6].some(c=>c[0]===r[0]))throw Error('Ambiguous authorization row')
 d[6].push([...r,samples[0][9],samples.length===1?samples[0][0]:''])
 seen.add(r[4].trim())
 }
}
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
 if(env.TK_CODE_IMPORT)mergeCodes(d,JSON.parse(env.TK_CODE_IMPORT))
 pack.records.rakan1real=JSON.stringify(d)
 const html=await (await overview({DATA:{get:async()=>({pack,synced:Date.now()})}})).text()
 if(!html.includes('寄样与物流')||[env.FEISHU_APP_SECRET,env.FEISHU_REFRESH_TOKEN,state.oauth?.access,state.oauth?.refresh,env.STATE_KEY].some(t=>t&&html.includes(t)))throw Error('Output validation failed')
 state.synced=Date.now()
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
 if(env.TK_EDIT){
 const state=await read()
 editCode(state,env.TK_EDIT,env.TK_EDIT_KEY)
 html=await (await overview({DATA:{get:async()=>({pack:state.pack,synced:state.synced})}})).text()
 await write(state)
 }else if(!env.CONNECTION&&!env.FEISHU_REFRESH_TOKEN){
   const {pack}=await read()
   html=(await (await overview({DATA:{get:async()=>({pack})}})).text()).replace('每日 18:00 计划同步 · 上次成功 等待首次同步','历史周报 · 飞书待连接').replace('云端累计记录','归档数据').replaceAll('>0</strong>','>—</strong>')
 }else html=await publish(env,read,write)
 fs.mkdirSync('public',{recursive:true});fs.writeFileSync('public/index.html',html)
}
if(process.env.GITHUB_ACTIONS==='true')main().catch(()=>{console.error('Report update failed. Check the request, sync settings or storage branch.');process.exitCode=1})


