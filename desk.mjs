const safeHeaders={'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','cross-origin-resource-policy':'same-origin'}
function send(data,status=200){return Response.json(data,{status,headers:safeHeaders})}
async function feishu(env,db){
 if(!env.FEISHU_APP_ID||!env.FEISHU_APP_SECRET||!env.FEISHU_TABLE_URL)return send({error:'云端飞书尚未配置。试运行期间请继续使用本地同步。'},412)
 const target=new URL(env.FEISHU_TABLE_URL),base=target.pathname.split('/').pop(),table=target.searchParams.get('table'),view=target.searchParams.get('view')
 if(!base||!table||!view||![base,table,view].every(s=>/^[a-zA-Z0-9]+$/.test(s)))return send({error:'请核对服务端配置的寄样视图。'},400)
 let auth=await db.get('oauth'),tok=auth?.value||{},secret=env.FEISHU_APP_SECRET
 if(!tok.access||Date.now()>=tok.until){
 let refresh=tok.refresh||env.FEISHU_REFRESH_TOKEN
 if(!refresh)return send({error:'需要在服务端配置独立飞书授权。'},412)
 let response=await fetch('https://accounts.feishu.cn/oauth/v3/token',{method:'POST',redirect:'error',body:new URLSearchParams({client_id:env.FEISHU_APP_ID,client_secret:secret,grant_type:'refresh_token',refresh_token:refresh})})
 let j=await response.json()
 if(!j.access_token)return send({error:'飞书授权需更新，请联系管理员。'},412)
 tok={access:j.access_token,until:Date.now()+Math.max(0,(Number(j.expires_in)||7200)-180)*1000,refresh:j.refresh_token||refresh}
 if(!await db.put('oauth',tok,auth?.etag))return send({error:'另一设备正在同步，请稍后刷新。'},409)
 }
 const skuText=v=>Array.isArray(v)?v.map(skuText).join(" ").trim():v&&typeof v==="object"?skuText(v.text||v.value||v.name||""):String(v??"").trim()
 const isTracking=k=>/^(?:(?:快递|物流|运单|运输|包裹|货运|配送|发货|追踪|跟踪|面单|快递运|物流运|物流跟踪|样品物流|样品快递)(?:单)?(?:号|号码|编号|编码|码|信息|详情)|单号|tracking(?:id|number|no|code)|awb(?:number|no)?|运单号)(?:[（(].*?[）)])?$/i.test(k.replace(/[\s._-]/g,''))
 const report=new Map()
 const count=(k,v)=>{
 const text=skuText(v)
 if(!text)return
 let r=report.get(k)||[0,0,0]
 r[0]++
 if(/^(?:SPXMY|MY[0-9]|J[T&]|NJV|NINJA|DHL|LEXMY|E[A-Z]\d{9}MY|FLASH|YTO)/i.test(text))r[1]++
 if(/^[A-Z0-9-]{9,25}$/i.test(text)&&/\d{5}/.test(text))r[2]++
 report.set(k,r)
 }
 async function audit(){
 const root='https://open.feishu.cn/open-apis/bitable/v1/apps/'+base+'/tables'
 const get=async p=>(await fetch(root+p,{headers:{Authorization:'Bearer '+tok.access},redirect:'error'})).json()
 const tables=await get('?page_size=100')
 const list=tables.data?.items||[{table_id:table}]
 console.log('Table count',list.length)
 for(let t of [list.find(r=>r.table_id===table)||{table_id:table},...list.filter(r=>r.table_id!==table).slice(0,10)]){
 const schema=await get('/'+t.table_id+'/fields?page_size=100')
 const columns=schema.data?.items||[]
 const labels=columns.map(({field_name:k,type},i)=>{
 let name=/快递|单号|运单|物流|包裹|货运|邮寄|面单|配送|寄件|订单|tracking|awb|courier|parcel|shipment|寄样|快递|发货|签收|运输|追踪|跟踪|邮政|j&t|spx|编号|物流|样品|条码|快遞|單號/i.test(k)&&!/[\r\n:@]|\d{5}/.test(k)?k.slice(0,32):'#'+i
 let stats=report.get(k)
 if(t.table_id!==table&&name.startsWith('#'))return null
 return [name,type,...(t.table_id===table?(stats||[0]):[])]
 }).filter(Boolean)
 console.log('TrackingSchema',t.table_id===table?'main':'other',schema.code,JSON.stringify(labels))
 }
 }

 const columns=new Set()
 let rows=[],cursor='',seen=new Set()
 do{
 let params=new URLSearchParams({page_size:'500',view_id:view})
 if(cursor)params.set('page_token',cursor)
 if(seen.size>=40)throw Error('pagination limit');let result=await fetch('https://open.feishu.cn/open-apis/bitable/v1/apps/'+base+'/tables/'+table+'/records?'+params,{headers:{Authorization:'Bearer '+tok.access},redirect:'error'})
 let {code,data}=await result.json()
 if(code!==0||!Array.isArray(data?.items))return send({error:'飞书读取未完成，请检查只读权限。'},502)
 for(let item of data.items){
 const fields=Object.fromEntries(Object.entries(item.fields).filter(([k])=>/^(达人ID|联系方式|开发进度|填写时间|快递单号|样品订单号|视频链接[1-6]|SKU.*产品.*|商品名称|产品名称|寄样产品|SKU)$/.test(k)))
 for(const [k,v] of Object.entries(item.fields)){count(k,v);
 if(/物流|快递|单号|运单|tracking|awb|配送|寄件|面单|包裹|发货/i.test(k)&&k.length<35&&!/\d{5,}/.test(k))columns.add(k)
 if(isTracking(k)&&!/(信息|详情)/.test(k)&&skuText(v)&&!skuText(fields['快递单号']))fields['快递单号']=skuText(v)
 }
 rows.push({record_id:item.record_id,fields})
 }
 cursor=data.has_more?data.page_token:''
 if(data.has_more&&(!cursor||seen.has(cursor)))throw Error()
 seen.add(cursor)
 }while(cursor)
 if(env.GITHUB_ACTIONS)await audit().catch(()=>console.log('Schema check failed'))
 console.log('Shipment field names',JSON.stringify([...columns].filter(k=>!/[\r\n:]/.test(k))))
 return send({rows})
}

async function overview(env){
 const current=await env.DATA.get('snapshot','json')
 let pack=current?.pack,d=JSON.parse(pack?.records?.rakan1real||'{}')
 const escape=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
 const display=v=>v&&typeof v==='object'?JSON.stringify(v):v
 function table(title,headers,rows,open=false){
  if(!Array.isArray(rows)||!rows.length||!Array.isArray(headers))return ''
  return '<details '+(open?'open':'')+'><summary>'+escape(title)+' · '+rows.length+'</summary><div class="scroll"><table><thead><tr>'+headers.map(h=>'<th>'+escape(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.filter(Array.isArray).map(row=>'<tr>'+row.map(v=>'<td>'+escape(display(v))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div></details>'
 }
 let detail=table('达人与联系方式','达人账号 联系方式 类目 语言 负责人 合作阶段 备注'.split(' '),d[2],true)
 +table('寄样与物流','达人账号 商品 填写日期 样品订单号 快递单号 视频及备注 寄样ID'.split(' '),(d[3]||[]).map(r=>{const note=String(r[7]||''),order=note.match(/【飞书】([^【]*)/)?.[1]||'';return [r[1],r[2],r[8]||r[3],order,r[4],note.replace(/【飞书】[^【]*/,''),r[0]]}).sort((a,b)=>String(b[2]).localeCompare(String(a[2]))))
 +table('视频表现','视频ID 寄样ID 视频链接 发布日期 历史日均自然单 昨日自然单 昨日GMV 授权码 到期日期 备注'.split(' '),d[4])
 +table('Spark Ads 授权码','授权ID 达人账号 商品 视频链接 授权码 到期日期 备注'.split(' '),d[6])
 +table('跟进记录',['达人','跟进详情'],Object.entries(d.follow||{}))
 for(let f of Object.values(pack?.files||{})){
  if(!Array.isArray(f?.panels))continue
  detail+='<h2>'+escape(f.title)+' · '+escape(f.start)+' 至 '+escape(f.end)+'</h2>'+f.panels.filter(Array.isArray).map(p=>table(p[0],p[1],p[2])).join('')
 }
 const labels=['联盟 GMV · RM','视频 GMV · RM','广告成本 · USD','广告报表 ROI']
 const periods=new Map()
 for(let r of [JSON.parse(env.TK_BASELINE||'null'),...Object.values(pack?.files||{})]){
  if(!r||![r.start,r.end].every(t=>typeof t==='string'&&/^\d{4}-\d\d-\d\d$/.test(t))||!Array.isArray(r.cards))continue
  const values=labels.map(l=>{
   const v=r.cards.find(a=>Array.isArray(a)&&a[0]===l)?.[1]
   return /^(?:\d{1,9}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{1,2})?$/.test(String(v))?Number(String(v).replaceAll(',','')).toLocaleString('en-US',{minimumFractionDigits:2}):'—'
  })
  if(values.some(v=>v!=='—'))periods.set(r.start+' 至 '+r.end,values)
 }
 const weeks=[...periods].sort((a,b)=>b[0].localeCompare(a[0]))
 const cards=(names,values)=>'<div class="grid">'+names.map((n,i)=>'<section>'+n+'<strong>'+values[i]+'</strong></section>').join('')+'</div>'
 const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="900"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><meta name="robots" content="noindex,nofollow"><title>TK 达人分析工作台 · 经营概览</title>
 <style>*{box-sizing:border-box}body{margin:0;background:#f3f7f6;color:#153431;font:15px/1.65 system-ui,"Microsoft YaHei",sans-serif}main{max-width:1120px;margin:auto;padding:36px 5%}header{display:flex;align-items:center;gap:12px;border-bottom:1px solid #d6e2df;padding-bottom:22px}b{background:#046c60;color:white;border-radius:11px;padding:7px 11px}a{margin-left:auto;color:#046c60;font-size:14px}h1{margin:32px 0 4px;font-size:30px}h2{font-size:19px;margin-top:32px}p,section{color:#536b67}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}section{background:white;border:1px solid #dce8e4;border-radius:15px;padding:20px 16px;font-size:14px}strong{display:block;font-size:clamp(21px,2.6vw,30px);color:#143834;font-variant-numeric:tabular-nums;margin-top:8px}section:first-child{background:#056c60;color:#dbfffa}section:first-child strong{color:white}small{color:#526762}@media(max-width:800px){.grid{grid-template-columns:1fr 1fr;gap:9px}section{padding:14px 10px}header{gap:7px;font-size:13px}}</style>
 <style>details{background:white;margin:12px 0;border:1px solid #dce8e4;border-radius:12px}summary{cursor:pointer;padding:16px;font-weight:600}.scroll{overflow:auto;max-height:56vh}table{border-collapse:collapse;width:100%;font-size:14px}td,th{padding:10px 14px;text-align:left;border-top:1px solid #e6efee;min-width:100px;max-width:360px;overflow-wrap:anywhere}th{white-space:nowrap;position:sticky;top:0;background:#e0f2ef}tr:hover{background:#f4faf9}</style>
 <main><header><b>TK</b>达人分析工作台</header>
 <h1>马来西亚店铺经营概览</h1><small>MY　 /　 UTC+8　 /　 公开只读 · 每日 18:00 计划同步 · 上次成功 ${current?.synced?new Date(current.synced).toLocaleString("zh-CN",{timeZone:"Asia/Kuala_Lumpur"}):"等待首次同步"}</small>
 ${current?'<h2>云端累计记录</h2>'+cards(['达人记录','寄样记录','视频记录','周报周期'],[2,3,4].map(i=>Array.isArray(d[i])?d[i].length:'—').concat(weeks.length)):'<p>当前展示已归档的周报汇总，达人及寄样明细尚未同步到云端。</p>'}
 ${detail}
 ${weeks.map(([dates,v])=>'<h2>'+dates+'</h2>'+cards(labels,v)).join('')}
 <p>联盟与视频成交额存在重叠，请勿相加。广告成本按美元展示，联盟成交额按马币展示。</p></main></html>`
 return new Response(html,{headers:{...safeHeaders,'content-type':'text/html;charset=utf-8','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}})
}

function mergeRows(rows,d,parents={}){let sourceRows,sourceMode,orphans,mode='real',review,readData=()=>parents;
function skuOf(f){return skuText(f['SKU（产品）']||f['SKU(产品)']||f[Object.keys(f).find(k=>/^SKU.*产品/i.test(k))]||f['产品名称']||f['商品名称']||f['寄样产品']||f['SKU'])}
function skuText(v){
if(Array.isArray(v))return [...new Set(v.map(skuText).filter(Boolean))].join(' / ')
if(v&&typeof v==='object')return skuText(v.text||v.name||v.value||v.display_value||v.link_record_ids||'')
return String(v??'').trim()
}
function assignRows(rows){
sourceRows=rows;sourceMode=mode;orphans=[]
const pairs=readData('parents',{}),norm=x=>Array.isArray(x)?x.map(norm).join(' ').trim():String(x?.text||x?.value||x||'').trim(),people=new Map,orders=new Map
for(let {record_id,fields:f} of rows){let a=norm(f['达人ID']),o=norm(f['样品订单号']);if(!a)continue;people.set(record_id,a);if(o){if(!orders.has(o))orders.set(o,new Set);orders.get(o).add(a)}}
let prev='',count=0
let result=rows.map(item=>{
let f=item.fields,id=item.record_id,order=norm(f['样品订单号'])
if(people.has(id)){prev=people.get(id);return item}
let known=''
let list=orders.get(order),who=pairs[id]??(known||(list?.size===1?[...list][0]:''))
let date=norm(f['填写时间']);if(/^\d{13}$/.test(date))date=new Date(+date+28800000).toISOString().slice(0,10)
orphans.push({id,order,who,prev,date,prod:skuOf(f),how:id in pairs?(who?'已确认':'已解绑'):known?'截图确认':who?'同订单':'待核对'})
if(!who)return item
count++;return {...item,fields:{...f,'达人ID':who}}
})
return [result,count]
}
function readContacts(raw){
 if(Array.isArray(raw))return raw.flatMap(readContacts)
 if(raw&&typeof raw==='object')return readContacts(raw.phone||raw.mobile||raw.number||raw.value||raw.link||raw.text||raw.name)
 return String(raw??'').split(/[\n,，;；、|]+/).flatMap(x=>x.trim().split(/\s+\/\s+|(?<=\d)\/(?=\+?\d)/)).map(x=>x.trim()).filter(x=>x&&!/^(?:-|—|无|暂无|空|未填|n\/a|null|none)$/i.test(x))
}
function updateContacts(x,rows){
 let next={}
 for(let r of rows){
 let f=r.fields,id=skuText(f['达人ID']),k=contactId(id)
 if(k==='@')continue
 let list=next[k]??=[]
 for(let v of readContacts(f['联系方式']))if(!list.includes(v))list.push(v)
 }
 for(let a of x[2]){
 let k=contactId(a[0]),prev=x.fsContacts?.[k]||[],items=next[k]||[]
 if(!a[1]||prev.join('；')===a[1]||items.includes(a[1]))a[1]=items.join('；')
 }
 x.fsContacts=next
}
let matched;[rows,matched]=assignRows(rows);
let x=structuredClone(d),skip=0,added=0,held=[],ok=new Set()
for(let item of rows){
let a=item.fields,val=t=>{let conv=o=>Array.isArray(o)?o.map(conv).join(' '):o&&typeof o==='object'?conv(o.link||o.text||o.name||o.value||''):String(o??'');return conv(a[t]).trim()}
let id=val('达人ID'),prod=skuOf(a),no=val('快递单号'),order=val('样品订单号'),date=val('填写时间')
if(/^\d{13}$/.test(date))date=new Date(+date+28800000).toISOString().slice(0,10)
let m=date.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/)
let reason=val('开发进度')!=='已寄样'?(val('开发进度')||'进度空白'):!id?'缺达人ID':!prod?'缺商品':!m?'日期异常':''
let urls=[1,2,3,4,5,6].map(i=>val('视频链接'+i))
if(!reason&&urls.some(Boolean)&&!urls.some(t=>/^https?:\/\//i.test(t)))reason='请核对视频链接'
if(reason){held.push([date,reason,id,prod,order]);skip++;continue}
date=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0')
if(!isFinite(age(date))||age(date)<0){held.push([date,"日期异常",id,prod,order]);skip++;continue}
let key='FSR-'+item.record_id,r=x[3].find(r=>r[0]===key||r[0]==='FS-'+(order||no)+'-'+id+'-'+prod)
let person=x[2].find(z=>z[0]===id)
if(!person){person=[id,'','','','','',''];x[2].push(person)}
person[5]=val('开发进度')||person[5]
if(!r){r=[key,id,prod,'','','',0,'',''];x[3].push(r);added++}
ok.add(r[0]);r[1]=id;r[2]=prod;r[4]=no||r[4];r[8]=date
let links=[1,2,3,4,5,6].map(n=>val('视频链接'+n)).filter(t=>/https?:\/\//i.test(t))
r[7]=String(r[7]).split('【飞书】')[0]+'【飞书】'+order+(links.length?'【已出片】'+links.join(' '):'');if(links.length){let w=(x.follow??={})[fkey(id)]??={};for(let u of links)(w.seen??={})[videoKey(u)]??=day()}
}
for(let r of x[3])if(r[0].startsWith('FSR-')&&!ok.has(r[0])&&!r[7].includes('【暂停催更】'))r[7]+='【暂停催更】'
review=held

updateContacts(x,rows);return x}
const ccKey=s=>String(s||'').trim().replace(/^@/,'').toLowerCase(),contactId=s=>'@'+ccKey(s),fkey=contactId,day=()=>new Date(Date.now()+28800000).toISOString().slice(0,10),age=t=>(Date.parse(day())-Date.parse(t))/86400000,videoKey=u=>String(u).match(/video\/(\d+)/)?.[1]||u

export {overview,mergeRows,feishu}


