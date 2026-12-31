function adKey(u){
 const t=String(u||'').trim()
 if(/^\d{15,21}$/.test(t))return t
 try{
 const a=new URL(t)
 if(!/(^|\.)tiktok\.com$/i.test(a.hostname))return ''
 const id=a.pathname.match(/\/(?:video|v)\/(\d{15,21})(?:[/.]|$)/)?.[1]||a.searchParams.get('item_id')
 if(/^\d{15,21}$/.test(id))return id
 if(/^\/(?:t\/)?[a-zA-Z0-9_-]{5,}\/?$/.test(a.pathname)&&(/^(vm|vt)\./.test(a.hostname)||a.pathname.startsWith('/t/')))return a.hostname+a.pathname.replace(/\/$/,'')
 }catch{}
 return ''
}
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
 return applyChange(state,JSON.parse(Buffer.concat([cipher.update(packet.subarray(396,-16)),cipher.final()])))
}
const fingerprint=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
import {gunzipSync} from 'node:zlib'
function scanChange(state,p){
 const log=state.pack.audit||[],now=Date.now()
 if(p.prev!==fingerprint(log))throw Error('Conflict')
 const check=b=>{if(!b)throw Error('Invalid audit')}
 const str=(x,n)=>typeof x==='string'&&x.length<=n
 if(p.kind==='review'){
 const {key,reason,stage,note,delay}=p
 check(str(key,600)&&str(reason,40)&&str(stage,40)&&str(note,500)&&[0,1].includes(delay))
 const [shop,sku]=JSON.parse(key)
 check(log.some(e=>e.shop===shop&&e.sku===sku))
 state.pack.audit=log.concat({key,reason,stage,note,delay,now})
 return
 }
 const {part,total,token,body}=p
 check(str(token,40)&&/^[0-9a-f-]{36}$/.test(token)&&Number.isInteger(total)&&total>0&&total<=100&&Number.isInteger(part)&&part>=0&&part<total&&str(body,14000)&&/^[\w+/=]+$/.test(body))
 const queue=state.scanQueue??={}
 for(const k of Object.keys(queue))if(now-queue[k].now>86400000)delete queue[k]
 const q=queue[token]||{now,parts:[],prev:p.prev}
 check(q.prev===p.prev&&q.parts.length===part)
 if(part+1<total){q.parts.push(body);queue[token]=q;return}
 const batch=JSON.parse(gunzipSync(Buffer.from(q.parts.join('')+body,'base64'),{maxOutputLength:12000000}).toString())
 check(Array.isArray(batch)&&batch.length>0&&batch.length<=100)
 const seen=new Set(),next=log.slice()
 for(const {shop,sku,rows} of batch){
 const k=shop+sku
 check(['一店','二店'].includes(shop)&&str(sku,150)&&sku.trim()&&!seen.has(k)&&Array.isArray(rows)&&rows.length)
 seen.add(k)
 const ids=new Set()
 for(const r of rows){
 check(Array.isArray(r)&&r.length===3&&str(r[0],21)&&/^\d{15,21}$/.test(r[0])&&!ids.has(r[0])&&str(r[1],180)&&str(r[2],80))
 ids.add(r[0])
 }
 next.push({shop,sku,rows,now})
 }
 delete queue[token];state.pack.audit=next
}

export function applyChange(state,packet){
 const {id,prev,values,issued,kind='edit',sampleId}=packet
 const d=JSON.parse(state.pack.records.rakan1real)
 if(!Number.isFinite(issued)||Math.abs(Date.now()-issued)>86400000)throw Error('Expired')
 if(kind==="scan"||kind==="review")return scanChange(state,packet)
 const sample=d[3].find(x=>x[0]===sampleId&&!String(x[7]).includes('【暂停催更】'))
 if(kind==='memo'){
 if(!sample||typeof packet.memo!=='string')throw Error('Invalid memo')
 if(prev!==fingerprint(sample))throw Error('Conflict')
 }else if(kind==='asset'){
 if(!sample||!Array.isArray(values)||values.length!==2)throw Error('Invalid asset')
 if(prev!==fingerprint(sample))throw Error('Conflict')
 const [url,remove]=values
 const stored=(sample[11]?.adVideos||[]).includes(url)||String(sample[7]).match(/https?:\/\/[^\s【】]+/gi)?.includes(url)||d[4].some(v=>v[1]===sampleId&&v[2]===url)
 if(url===''){
 if(typeof remove!=='boolean')throw Error('Invalid flag')
 const flags=sample[11]??={}
 if(remove)delete flags.adPending
 else flags.adPending=new Date(Date.now()+28800000).toISOString().slice(0,10)
 }else{
 if(typeof url!=='string'||!stored&&url.length>1000||url.trim()!==url||!stored&&!adKey(url)||(!/^\d{15,21}$/.test(url)&&!/^https?:\/\//i.test(url))||typeof remove!=='boolean')throw Error('Invalid URL')
 const flags=sample[11]??={},list=flags.adVideos||[]
 flags.adVideos=remove?list.filter(v=>v!==url&&(!adKey(url)||adKey(v)!==adKey(url))):[...new Set([...list,url])]
 }
 }else if(kind==='task'){
 if(!sample||!['checked','registered','received','script','chased','published'].includes(values))throw Error('Invalid task')
 if(prev!==fingerprint(sample))throw Error('Conflict')
 const flags=sample[11]??={}
 flags[values]=new Date(Date.now()+28800000).toISOString().slice(0,10)
 }else{
 const adding=kind==='add'
 if(adding&&(!sample||!/^AC-[0-9a-f-]{36}$/.test(id)))throw Error('Invalid target')
 const r=adding?[id,sample[1],'','','','','',sample[9],sampleId]:d[6].find(x=>x[0]===id)
 if(!r||!Array.isArray(values)||values.length!==5||!values.every(x=>typeof x==='string'&&x===x.trim()&&x.length<=2000))throw Error('Invalid fields')
 if(adding?d[6].some(x=>x[0]===id)||fingerprint(sample)!==prev:fingerprint(r)!==prev)throw Error('Conflict')
 const [product,url,code,until,note]=values
 if(!/^#[A-Za-z0-9+/_=-]{40,}$/.test(code)||url&&(!/^https?:\/\/[^\s]+$/i.test(url)||!URL.canParse(url))||until&&(!/^\d{4}-\d{2}-\d{2}$/.test(until)||new Date(until).toISOString().slice(0,10)!==until))throw Error('Invalid fields')
 if(d[6].some(x=>x!==r&&(x[4]===code||url&&x[3]===url))||d[4].some(x=>x[7]===code||url&&x[2]===url&&x[7]))throw Error('Duplicate')
 r.splice(2,5,product,url,code,until,note)
 if(adding)d[6].push(r)
 }
 if(packet.memo!==undefined){
 if(!sample||!['task','add','asset','memo'].includes(kind)||typeof packet.memo!=='string'||packet.memo.length>300)throw Error('Invalid memo')
 const flags=sample[11]??={}
 if(packet.memo.trim())flags.memo=packet.memo.trim()
 else delete flags.memo
 }
 state.pack.records.rakan1real=JSON.stringify(d)
}
async function issueChange(env,read,write,headers){
 const event=JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH,'utf8'))
 const issue=event.issue
 if(event.action!=='opened'||issue.user.id!==368238611||event.sender.id!==368238611||env.GITHUB_REPOSITORY!=='Henven826/tk-my-report-3m7k'||!/^TK-SAVE [0-9a-f]{24}$/.test(issue.title))throw Error('Unauthorized')
 const input=issue.body.trim()
 if(input.length>22000||!/^TK1:[A-Za-z0-9+/]+=*$/.test(input))throw Error('Format')
 const ticket=fingerprint(input).slice(0,24)
 if(issue.title!=='TK-SAVE '+ticket)throw Error('Wrong ticket')
 const state=await read()
 const receipts=state.receipts??={}
 if(!Object.hasOwn(receipts,ticket)){
 let result='saved'
 try{editCode(state,input.slice(4),env.TK_EDIT_KEY)}
 catch(e){result=e.message==='Conflict'?'conflict':e.message==='Duplicate'?'duplicate':'invalid'}
 receipts[ticket]=result
 state.receipts=Object.fromEntries(Object.entries(receipts).slice(-60))
 await write(state)
 }
 const status=receipts[ticket]
 const url='https://api.github.com/repos/'+env.GITHUB_REPOSITORY+'/issues/'+issue.number
 await fetch(url,{method:'PATCH',redirect:'error',headers,body:JSON.stringify({state:'closed',title:'TK-SAVE '+ticket+' · '+status,body:'请求已处理。请返回工作台查看同步状态。'})}).catch(()=>{})
 return state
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
 let sha,latest
 async function read(){
 const r=await fetch(endpoint+'?ref=storage',{headers,redirect:'error'})
 if(!r.ok)throw Error('Read state')
 const obj=await r.json();sha=obj.sha
 let raw=obj.content?Buffer.from(obj.content,'base64').toString():null
 if(!raw){const rawRes=await fetch(endpoint+'?ref='+encodeURIComponent('storage'),{headers:{...headers,Accept:'application/vnd.github.raw+json'},redirect:'error'});if(!rawRes.ok)throw Error('Read large state');raw=await rawRes.text()}
 return latest=unseal(raw,env.STATE_KEY)
 }
 async function write(state){
 const content=Buffer.from(seal(state,env.STATE_KEY)).toString('base64')
 const result=await fetch(endpoint,{method:'PUT',headers:{...headers,'Content-Type':'application/json'},redirect:'error',body:JSON.stringify({branch:'storage',message:'Save encrypted sync state',sha,content})})
 if(!result.ok)throw Error('Concurrent update or storage failure')
 sha=(await result.json()).content.sha
 }
 let html
 if(env.GITHUB_EVENT_NAME==='issues'){
 const state=await issueChange(env,read,write,headers)
 html=await (await overview({DATA:{get:async()=>({pack:state.pack,synced:state.synced})}})).text()
 }else if(env.TK_EDIT){
 const state=await read()
 editCode(state,env.TK_EDIT,env.TK_EDIT_KEY)
 html=await (await overview({DATA:{get:async()=>({pack:state.pack,synced:state.synced})}})).text()
 await write(state)
 }else if(!env.CONNECTION&&!env.FEISHU_REFRESH_TOKEN){
   const {pack}=await read()
   html=(await (await overview({DATA:{get:async()=>({pack})}})).text()).replace('每日 18:00 计划同步 · 上次成功 等待首次同步','历史周报 · 飞书待连接').replace('云端累计记录','归档数据').replaceAll('>0</strong>','>—</strong>')
 }else html=await publish(env,read,write)
 fs.mkdirSync('public',{recursive:true});fs.writeFileSync('public/index.html',html)
 fs.writeFileSync('public/version.json',JSON.stringify({revision:process.env.GITHUB_RUN_ID+'-'+process.env.GITHUB_RUN_ATTEMPT,receipts:latest?.receipts||{}}))
}
if(process.env.GITHUB_ACTIONS==='true')main().catch(()=>{console.error('Report update failed. Check the request, sync settings or storage branch.');process.exitCode=1})


