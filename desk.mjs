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

 let rows=[],cursor='',seen=new Set()
 do{
 let params=new URLSearchParams({page_size:'500',view_id:view})
 if(cursor)params.set('page_token',cursor)
 if(seen.size>=40)throw Error('pagination limit');let result=await fetch('https://open.feishu.cn/open-apis/bitable/v1/apps/'+base+'/tables/'+table+'/records?'+params,{headers:{Authorization:'Bearer '+tok.access},redirect:'error'})
 let {code,data}=await result.json()
 if(code!==0||!Array.isArray(data?.items))return send({error:'飞书读取未完成，请检查只读权限。'},502)
 for(let item of data.items){
 const fields=Object.fromEntries(Object.entries(item.fields).filter(([k])=>/^(授权码|已查物流|已发脚本|最后催发日期|店铺归属|达人ID|联系方式|开发进度|填写时间|快递单号|样品订单号|视频链接[1-6]|SKU.*产品.*|商品名称|产品名称|寄样产品|SKU)$/.test(k)))
 for(const [k,v] of Object.entries(item.fields)){
 if(isTracking(k)&&!/(信息|详情)/.test(k)&&skuText(v)&&!skuText(fields['快递单号']))fields['快递单号']=skuText(v)
 }
 rows.push({record_id:item.record_id,fields})
 }
 cursor=data.has_more?data.page_token:''
 if(data.has_more&&(!cursor||seen.has(cursor)))throw Error()
 seen.add(cursor)
 }while(cursor)
 const selected=new Map(rows.map(r=>[r.record_id,r]))
 let found=0,matched=0,total=0,token='',visited=new Set()
 do{
 const q=new URLSearchParams({page_size:'500',field_names:JSON.stringify(['快递单号'])})
 if(token)q.set('page_token',token)
 const reply=await fetch('https://open.feishu.cn/open-apis/bitable/v1/apps/'+base+'/tables/'+table+'/records?'+q,{headers:{Authorization:'Bearer '+tok.access},redirect:'error'})
 const j=await reply.json()
 if(j.code!==0||!Array.isArray(j.data?.items))throw Error('Tracking read failed')
 for(const item of j.data.items){
 total++
 const value=skuText(item.fields?.['快递单号'])
 if(!value)continue
 found++
 const row=selected.get(item.record_id)
 if(row){row.fields['快递单号']=value;matched++}
 }
 token=j.data.has_more?j.data.page_token:''
 if(j.data.has_more&&(!token||visited.has(token)||visited.size>=40))throw Error('Tracking pagination failed')
 visited.add(token)
 }while(token)
 console.log('Tracking counts',JSON.stringify({total,found,matched}))

 return send({rows})
}

const HEAD="<!doctype html><html lang=zh><meta charset=utf-8><meta name=viewport content=\"width=device-width,initial-scale=1\"><meta name=robots content=\"noindex,nofollow\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\"><title>TK 达人分析工作台</title><style>\n*{box-sizing:border-box}body{margin:0;color:#192e36;background:#f4f6f8;font:14px/1.65 \"Microsoft YaHei\",sans-serif}aside{background:#102d32;color:white;position:fixed;inset:0 auto 0 0;width:208px;padding:25px 14px;overflow:auto}strong{font-size:24px;letter-spacing:1px;padding:12px}strong i{color:#78ebc6}small,label{color:#697e86;display:block;font-size:12px}aside small{color:#93b3b4;margin:20px 14px 8px}button,input,select,textarea{font:inherit;border:1px solid #dae3e6;border-radius:8px;background:white;color:inherit;padding:8px 13px;max-width:100%}button{cursor:pointer;margin:2px}button:hover{border-color:#00a48b;color:#008576}aside button{display:block;text-align:left;width:100%;background:none;border:0;padding:11px 15px;color:#c4d6d7}aside button.on{background:#235058;color:#8bffda}main{margin-left:208px;padding:28px 3.2%;max-width:1650px}header,.row{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}h1{font-size:25px;margin:0}h3{margin:0 0 12px}section,.card,dialog{border:1px solid #e1e8eb;border-radius:15px;background:white;padding:21px;overflow:auto}section,.grid{margin:19px 0}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:13px}.card b{font-size:30px;display:block;margin-top:6px}.card:first-child,.primary{background:#007e70;color:white;border-color:transparent}.card:first-child small,.primary:hover{color:#c0fff3}table{width:100%;border-collapse:collapse;text-align:left;white-space:nowrap}td,th{padding:13px 10px;border-bottom:1px solid #edf1f2;font-size:13px;max-width:310px;overflow:hidden;text-overflow:ellipsis}th{background:#f6f9fa;color:#637980;font-weight:500}td button{padding:4px 9px;font-size:12px}em{font-style:normal;color:#08796c;background:#def5ed;border-radius:6px;padding:4px 8px;font-size:12px}.hot{background:#fff0df;color:#b4551c}.red{color:#bc394c;background:#ffe7ea}dialog{width:650px;color:inherit;max-height:90vh}dialog::backdrop{background:#102d3270}label input,label select,textarea{width:100%;display:block;color:#203c45;margin:5px 0}a{color:teal}progress{accent-color:#008a78;width:100%;height:12px}.split{display:grid;grid-template-columns:1.6fr 1fr;gap:16px}.split section{min-width:0;margin:0}.note{margin:16px 0;color:#61767d;font-size:13px}textarea{height:145px}footer{font-size:12px;color:#73888c;margin:24px 0}\n@media(max-width:950px){aside{position:static;width:auto;padding:10px}aside button{width:auto;display:inline-block;padding:6px}aside small{display:none}main{margin:0}.split{grid-template-columns:1fr}.grid{grid-template-columns:repeat(2,1fr)}.card{padding:12px}}\n.hookwall{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,285px),1fr));gap:14px;margin-top:20px}.hookwall article{border:1px solid #dde6e7;border-top:4px solid #168678;border-radius:14px;padding:18px;overflow-wrap:anywhere;background:#fafdfc}.hookwall h3{margin:10px 0}.hookwall p{margin:0 0 14px;white-space:pre-wrap}#maps{grid-template-columns:1fr 1fr}#ort,#wranks{overflow:auto}#wmsg{color:#955525}.sku{white-space:normal;overflow-wrap:anywhere;min-width:100px;max-width:225px;font-weight:600}.productChoices{grid-column:1/-1;max-height:105px;overflow:auto}.productChoices button{padding:3px 8px;font-size:13px;color:#007e70}#presult{overflow:auto}#wranks td small{white-space:normal;min-width:108px}.fops{white-space:normal;min-width:180px;max-width:295px}#ff input{display:block;width:100%}#dlg:has(.fops){width:min(1000px,95vw)}#dlg h3{margin-top:16px}#dlg:has(.fops) td{white-space:normal;overflow-wrap:anywhere}#frows .sku{min-width:75px}#frows td{padding:11px 6px}#frows td:first-child button{color:#007e70;border:none;font-weight:600;max-width:175px;overflow-wrap:anywhere;white-space:normal}#frows td:nth-child(4){white-space:normal;min-width:105px}#body select{max-width:230px}#body{min-width:0}.scroll{overflow:auto;max-height:65vh}th{position:sticky;top:0;z-index:1}h3{margin:0}.row select{max-width:210px}.row{justify-content:flex-start}.row h3{margin-right:auto}header{margin-bottom:18px}td{white-space:normal;min-width:90px;overflow-wrap:anywhere}td button{overflow-wrap:anywhere}td:nth-child(2),td:nth-child(3){min-width:145px}.blue{background:#eaf0ff;color:#38549b}#list{margin-top:15px}.card b{overflow-wrap:anywhere}.shops{display:flex;flex-wrap:wrap}aside strong{display:block}@media(max-width:620px){section{padding:12px}aside{white-space:nowrap;overflow-x:auto}aside strong{display:block}.shops button{padding:6px 9px}.card b{font-size:22px}.row input,.row select{max-width:100%}td{min-width:82px}td:nth-child(2){min-width:110px}}\r\n\n.milestones{display:flex;flex-wrap:wrap;gap:8px}.milestones span{background:#eef7f5;border-radius:9px;padding:9px 12px}.milestones small{color:#006d61}.scroll td:nth-child(6){min-width:155px;white-space:normal}.scroll td:nth-child(5){min-width:110px}#dlg{width:min(810px,95vw)}\n</style><body><aside id=nav></aside><main><header id=head></header><div id=body></div><footer id=sync></footer></main><dialog id=dlg></dialog><script type=\"application/json\" id=payload>"
const APP="const $=id=>document.getElementById(id),{d:raw,reports,synced}=JSON.parse($('payload').textContent)\nconst shops=['一店','二店',...(raw[3].some(r=>r[9]==='未标注')?['未标注']:[])],titles=['经营首页','今日任务','全部达人','寄样管理','转化钩子库','爆款雷达','达人授权码','','马来语话术','数据导出','达人视频周复盘','达人寄样明细','未履约记录'],icons=['◫','✓','◎','◇','▷','↗','◷','','✧','⇅','▥','▤','⚑']\nconst esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('\"','&quot;')\nconst ccKey=s=>String(s||'').trim().replace(/^@/,'').toLowerCase(),day=(n=0)=>new Date(Date.now()+28800000+n*86400000).toISOString().slice(0,10),age=t=>(Date.parse(day())-Date.parse(t))/86400000,videoKey=u=>String(u).match(/video\\/(\\d+)/)?.[1]||u\nconst mode='real',sample=v=>d[3].find(s=>s[0]===v[1]),samplesFor=a=>index.get(ccKey(a))||[]\nlet d,index,tasks,posted\nconst fkey=a=>\"@\"+ccKey(a)\nlet peopleFlow=[]\nconst firstTaskDay='2026-12-21'\nconst addDays=(t,n)=>new Date(Date.parse(t)+n*86400000).toISOString().slice(0,10)\nconst stages=[[1,'预计发货'],[3,'查物流、补单号和联系方式'],[7,'确认收货、发送脚本'],[15,'查视频、催发布'],[30,'未出片记未履约']]\nfunction plan(s,a,store,cs){\n const k=fkey(a[0]),f=d.follow?.[k]||{},meta=s[10]||{},t=s[8],n=age(t)\n const row={k,a,s,f,store,meta,product:s[2],t}\n const set=(state,action,date='')=>Object.assign(row,{state,action,date})\n if(!t||t<firstTaskDay)return set('历史寄样','仅供查阅')\n if(f.stop)return set('已放弃','停止提醒')\n const links=urlsFor(s),keys=links.map(videoKey)\n const matched=cs.filter(z=>z.k===4?d[4][z.i][1]===s[0]:z.r[3]?keys.includes(videoKey(z.r[3])):z.r[2]===s[2]&&samplesFor(a[0]).filter(q=>q[2]===s[2]).length===1)\n const expired=matched.filter(z=>z.r[5]&&age(z.r[5])>=-30).sort((a,b)=>a.r[5].localeCompare(b.r[5]))[0]\n if(expired){row.z=expired;return set('待续授权','联系续授权 · '+expired.r[5]+' 到期',addDays(expired.r[5],-30))}\n const missing=links.filter(u=>!matched.some(z=>z.r[3]&&videoKey(z.r[3])===videoKey(u)))\n const unbound=meta.authCount||0\n if(missing.length>unbound+matched.filter(z=>!z.r[3]).length){\n const when=missing.map(u=>f.seen?.[videoKey(u)]||meta.postedOn||day()).sort()[0]\n return set('待要授权码','已出视频，索取 365 天授权码',when)\n }\n if(unbound||matched.length)return set('已拿到授权码','已记录授权')\n if(links.length||posted.has(s[0]))return set('待要授权码','已出视频，索取 365 天授权码',meta.postedOn||day())\n if(n>=30)return set('未履约','30 天未见视频，核对是否漏填链接',addDays(t,30))\n const missingInfo=[!s[4]?'登记快递单号':'',!a[1]?'补联系方式':''].filter(Boolean)\n if(n<7&&!(meta.checked&&!missingInfo.length)){\n return set(n<1?'待发货':n<3?'预计在途':'待查物流',['查物流',...missingInfo].join('、'),addDays(t,3))\n }\n if(n<15&&!meta.script)return set('待确认收货','询问是否收货，已收到则发脚本，未收到则查物流',addDays(t,7))\n let offset=n<15?15:15+3*Math.floor((n-15)/3)\n if(meta.chased&&meta.chased>=addDays(t,offset)&&meta.chased<=day()){\n const next=addDays(meta.chased,3)\n return set('待复查视频',next>=addDays(t,30)?'最终核对视频':'复查视频，未发则继续催更',next>=addDays(t,30)?addDays(t,30):next)\n }\n return set(offset===15?'待查视频':'持续催发','查视频，未发催更，已发登记链接并索取授权码',addDays(t,offset))\n}\nfunction processFlow(){\n let codes=allCodes()\n peopleFlow=d[2].map(a=>{\n const ss=samplesFor(a[0]),k=fkey(a[0]),cs=codes.filter(z=>fkey(z.r[1])===k)\n let details=ss.map(s=>plan(s,a,shopOf(s),cs))\n let dates=details.filter(x=>x.date&&x.state!=='未履约').sort((a,b)=>a.date.localeCompare(b.date))\n const focus=dates.find(x=>x.date<=day())||details.find(x=>x.state==='未履约')||dates[0]||details[0]\n return {...focus,ss,details}\n })\n}\nfunction milestones(s){\n if(!s[8]||s[8]<firstTaskDay)return ''\n return '<div class=\"milestones\">'+stages.map(([n,label])=>'<span><small>T+'+n+' · '+addDays(s[8],n)+'</small>'+label+'</span>').join('')+'</div>'\n}\r\n\nfunction urlsFor(s){return [...new Set([...(String(s[7]).match(/https?:\\/\\/[^\\s【】]+/gi)||[]),...d[4].filter(v=>v[1]===s[0]).map(v=>v[2]).filter(Boolean)])]}\nfunction allCodes(){\nreturn [...d[6].map((r,i)=>({r,k:6,i})),...d[4].flatMap((v,i)=>{let s=sample(v);return v[7]&&s?[{r:[v[0],s[1],s[2],v[2],v[7],v[8],v[9]],k:4,i}]:[]})]\n}\nfunction grid(a){return '<div class=grid>'+a.map(([t,v])=>'<div class=card><small>'+t+'</small><b>'+v+'</b></div>').join('')+'</div>'}\nconst all=raw[3].filter(s=>!String(s[7]).includes('【暂停催更】')).sort((a,b)=>String(b[8]).localeCompare(String(a[8])))\nconst shopOf=r=>r[9]||'一店',order=r=>String(r[7]).split('【飞书】')[1]?.split('【')[0]||''\nconst group=store=>{\n const ss=all.filter(r=>shopOf(r)===store)\n index=new Map()\n for(const s of ss){let k=ccKey(s[1]);if(!index.has(k))index.set(k,[]);index.get(k).push(s)}\n const ids=new Set(ss.map(s=>s[0]))\n const links=new Set(ss.flatMap(s=>String(s[7]).match(/https?:\\/\\/[^\\s【】]+/gi)||[]).map(videoKey))\n d={...raw,2:raw[2].filter(r=>index.has(ccKey(r[0]))),3:ss,4:raw[4].filter(v=>ids.has(v[1])),6:raw[6].filter(c=>c[3]?links.has(videoKey(c[3])):all.filter(s=>ccKey(s[1])===ccKey(c[1])&&s[2]===c[2]).every(s=>shopOf(s)===store)&&index.has(ccKey(c[1])))}\n posted=new Set([...d[4].map(v=>v[1]),...ss.filter(s=>String(s[7]).includes('【已出片】')).map(s=>s[0])])\n processFlow()\n return {store,ss,people:peopleFlow.map(r=>({...r,store})),codes:allCodes().map(z=>[store,...z.r])}\n}\nconst groups=shops.map(group)\nlet ahead=false,shop='全部店铺',page=0,search='',sku='',state='',offset=0,panel=0,week=0,people,ss,codes,due,rs,rows,headers,filtered,report\nconst btn=(label,act,value='',cls='')=>'<button class=\"'+cls+'\" data-'+act+'=\"'+esc(value)+'\">'+esc(label)+'</button>'\nconst link=v=>/^https?:\\/\\/\\S+$/i.test(v)?'<a target=\"_blank\" rel=\"noreferrer\" href=\"'+esc(v)+'\">查看视频 ↗</a>':esc(v||'—')\nconst tag=v=>'<em class=\"'+(v==='二店'?'blue':v==='未标注'?'hot':v==='未履约'?'red':'')+'\">'+esc(v)+'</em>'\nfunction select(id,title,arr,v){return '<select id=\"'+id+'\"><option value=\"\">'+title+'</option>'+arr.map(x=>'<option '+(v===x?'selected':'')+'>'+esc(x)+'</option>').join('')+'</select>'}\nfunction draw(){\n const g=groups.filter(a=>shop==='全部店铺'||a.store===shop)\n people=g.flatMap(a=>a.people);ss=g.flatMap(a=>a.ss).sort((a,b)=>String(b[8]).localeCompare(String(a[8])));codes=g.flatMap(a=>a.codes)\n const plans=people.flatMap(p=>p.details),breach=plans.filter(r=>r.meta.failed||r.state==='未履约'),late=plans.filter(r=>r.state==='未履约')\n const upcoming=plans.filter(r=>r.date>day()).sort((a,b)=>a.date.localeCompare(b.date))\n due=plans.filter(r=>r.state!=='未履约'&&r.date&&r.date<=day()).sort((a,b)=>a.date.localeCompare(b.date))\n rs=reports.filter(f=>shop==='全部店铺'||f.shop===shop).sort((a,b)=>b.start.localeCompare(a.start))\n report=rs[week]||rs[0]\n $('nav').innerHTML='<strong style=\"font-size:17px;padding:5px\"><i>TK</i> 达人分析工作台</strong>'+[0,1,2,3,11,12,4,10,5,6,8,9].map(i=>({0:'<small>运营中心</small>',2:'<small>达人合作</small>',4:'<small>内容与授权</small>',8:'<small>运营工具</small>'}[i]||'')+btn(icons[i]+'　'+titles[i]+(i===1?'　'+due.length:i===12?'　'+late.length:''),'page',i,page===i?'on':'')).join('')\n $('head').innerHTML='<div><small>'+day()+'　/　MY SHOP</small><h1>'+titles[page]+'</h1></div><div class=shops>'+['全部店铺',...shops].map(x=>btn(x,'shop',x,shop===x?'primary':'')).join('')+'</div>'\n let top='',title=titles[page],extra=''\n let nums=[['全部达人',new Set(people.map(r=>r.k)).size],['寄样记录 · 笔',ss.length],['已出片 · 笔',ss.filter(s=>String(s[7]).includes('【已出片】')).length],['授权码',codes.length]]\n if(page<=2){\n if(page!==2)top=grid([['今日待办 · 笔',due.length],['已逾期',due.filter(r=>r.date<day()).length],['待要授权码',due.filter(r=>r.state==='待要授权码').length],['待续授权',due.filter(r=>r.z).length],['未履约',late.length]])\n const future=page!==2&&(ahead||!due.length)\n title=page===2?'全部达人':future?'即将跟进':'今日待办'\n if(page!==2)top+='<div class=row>'+btn('今日及逾期 · '+due.length,'agenda','due',!future?'primary':'')+btn('即将跟进 · '+upcoming.length,'agenda','ahead',future?'primary':'')+btn('未履约记录','page',12)+'</div>'\n headers=['店铺','达人昵称／账号','联系方式','产品','当前状态',page===2||future?'下次动作':'今天要做','提醒日期','逾期','填写日期','快递单号']\n rows=(page===2?people:future?upcoming:due).map(r=>[r.store,r.a[0],r.a[1],page===2?[...new Set(r.ss.map(s=>s[2]))].join(' / '):r.product||r.s?.[2],r.state,r.action,r.date,r.date&&r.date<=day()?age(r.date)?age(r.date)+' 天':'今天':'',r.t,r.s[4]])\n extra='<p class=note>飞书填写日为 T，次日预计发货。T+3 查物流、补单号及联系方式，T+7 确认收货发脚本，T+15 查视频，未发每 3 天复查，T+30 仍未出片记未履约。已出片优先要授权码。仅跟进 2026-12-21 起填写的寄样。</p>'\n if(page!==2&&!due.length&&upcoming.length)extra='<em>今天没有到期或逾期任务，下方显示接下来的安排。</em>'+extra\n }else if(page===12){\n title='未履约记录';headers=['店铺','达人账号','产品','填写日期','当前状态','未履约日期','联系方式','快递单号']\n rows=breach.map(r=>[r.store,r.a[0],r.product,r.t,r.state==='未履约'?'未履约':'已补交',r.meta.failed||r.date,r.a[1],r.s[4]])\n extra='<p class=note>以飞书已同步的视频链接或有效授权码为准。超过 30 天未记录出片的寄样移出今日待办。补录后保留逾期记录。</p>'\n }else if([3,11,9].includes(page)){\n top=grid(nums);title=page===11?'达人寄样明细':'寄样与物流'\n headers=['店铺','达人账号','产品','填写日期','样品订单号','快递单号','联系方式','视频链接','预计发货','预计到达','T+3 查物流','T+7 收货与脚本','T+15 查视频','T+30 最终检查']\n const book=new Map(people.map(r=>[r.k,r.a[1]]))\n rows=ss.map(s=>[shopOf(s),s[1],s[2],s[8],order(s),s[4],book.get(fkey(s[1])),(String(s[7]).match(/https?:\\/\\/[^\\s【】]+/g)||[]).join(' '),...[1,4,3,7,15,30].map(n=>addDays(s[8],n))])\n if(page===11)rows.sort((a,b)=>a[1].localeCompare(b[1]))\n }else if(page===6){headers=['店铺','授权ID','达人账号','商品','视频链接','授权码','到期日期','备注'];rows=codes\n }else if(page===8){\n headers=['环节','马来语话术'];rows=[['核对物流','Hai! Boleh saya sahkan nombor telefon untuk penghantaran sampel?'],['确认收货','Hai! Sampel dah sampai ke? Kalau dah terima, saya boleh kongsikan skrip video.'],['发送脚本','Ini skrip cadangan untuk video sampel. Boleh sesuaikan dengan gaya sendiri ya.'],['催发视频','Hai! Boleh saya tahu bila video produk ini akan dimuat naik? Terima kasih.'],['索取授权码','Boleh kongsikan kod Spark Ads untuk 365 hari? Terima kasih!']]\n }else{\n top=rs.length?'<div class=row>'+rs.map((f,i)=>btn(f.shop+' · '+f.start+' 至 '+f.end,'week',i,f===report?'primary':'')).join('')+'</div>':''\n if(!report){$('body').innerHTML='<section>'+esc(shop)+' 暂无已导入的周报。</section>';return}\n top+=grid(report.cards.map(c=>[esc(c[0]),esc(c[1])]))\n const panels=report.panels\n let pick=page===4?panels.find(p=>p[0]==='视频复拍'):page===5?panels.find(p=>p[0]==='全部视频'):panels[panel]\n if(page===10)top+='<div>'+panels.map((p,i)=>btn(p[0],'panel',i,i===panel?'primary':'')).join('')+'</div>'\n if(!pick)pick=panels[0]\n title=esc(pick[0]);headers=pick[1];rows=pick[2]\n if(page===5){title='视频成交榜';rows=[...rows].sort((a,b)=>Number(String(b[4]).replaceAll(',',''))-Number(String(a[4]).replaceAll(',','')))}\n if(page===4)extra='<p class=note>本期复拍候选，实际转化钩子需结合原视频核对。</p>'\n }\n const opts=i=>[...new Set(rows.map(r=>r[i]).filter(Boolean))].sort()\n $('body').innerHTML=top+'<section><div class=row><h3>'+title+'</h3><input id=query type=search placeholder=\"搜索账号、电话、产品或单号\" value=\"'+esc(search)+'\">'+(page<=2?select('state','全部状态',opts(4),state):'')+([0,1,2,3,11,9].includes(page)?select('sku','全部产品',[...new Set(ss.map(s=>s[2]))].sort(),sku):'')+btn('导出 CSV','csv')+'</div>'+extra+'<div id=list></div></section>'+(page===0?'<section><div class=row><h3>经营概览</h3>'+btn('复盘结果','page',10)+'</div>'+grid(nums)+'<div class=row>'+groups.map(x=>btn(x.store+' · '+x.ss.length+' 笔寄样','shop',x.store)).join('')+'</div></section>':'')\n list()\n}\r\n\nfunction list(){\n filtered=rows.filter(r=>(!state||r[4]===state)&&(!sku||(page===2?String(r[3]).split(' / ').includes(sku):r[page<=2?3:2]===sku))&&(!search||r.join(' ').toLowerCase().includes(search.toLowerCase())))\n $('list').innerHTML='<div class=row><small>共 '+filtered.length+' 条 · 第 '+(1+offset/40)+' / '+Math.max(1,Math.ceil(filtered.length/40))+' 页</small><div>'+(offset?btn('上一页','move',-40):'')+(offset+40<filtered.length?btn('下一页','move',40):'')+'</div></div><div class=scroll><table><thead><tr>'+headers.map(t=>'<th>'+esc(t)+'</th>').join('')+'</tr></thead><tbody>'+filtered.slice(offset,offset+40).map((r,i)=>'<tr>'+r.map((v,j)=>'<td>'+(headers[j]==='店铺'?tag(v):j===1&&headers[0]==='店铺'&&page!==6?btn(v,'person',i+offset):headers[j]==='当前状态'?tag(v):headers[j]==='视频链接'&&v?String(v).split(/\\s+/).map(link).join(' '):link(String(v??'')))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'+(!filtered.length?'<p class=note>当前店铺和筛选条件下暂无记录。</p>':'')\n}\nfunction person(i){\n const [store,who]=filtered[i]\n let r=people.find(x=>x.store===store&&x.k===fkey(who))\n if(!r)return\n $('dlg').innerHTML='<div class=row><h3>'+esc(store)+' · '+esc(who)+'</h3>'+btn('关闭','close')+'</div><p>'+esc(r.a[1])+'　'+tag(r.state)+'</p>'+r.details.map(({s,state,action,date})=>'<section><b>'+esc(s[2])+'</b>　'+tag(state)+'<p>'+esc(date)+'　'+esc(action)+'</p>'+milestones(s)+'<p>填写日期　'+esc(s[8])+'<br>样品订单号　'+esc(order(s))+'<br>快递单号　'+esc(s[4]||'未填写')+'</p>'+(String(s[7]).match(/https?:\\/\\/[^\\s【】]+/g)||[]).map(link).join(' ')+'</section>').join('')\n $('dlg').showModal()\n}\nfunction reset(){sku=state=search='';offset=0;draw()}\ndocument.addEventListener('click',e=>{\n const b=e.target.closest('button')?.dataset;if(!b)return\n if('agenda'in b){ahead=b.agenda==='ahead';reset();return}\n if('move'in b){offset+=Number(b.move);list();return}\n if('close'in b){$('dlg').close();return}\n if('person'in b){person(+b.person);return}\n if('csv'in b){\n const csv=[headers,...filtered].map(r=>r.map(v=>{let s=String(v??'');return '\"'+(/^\\s*[=+@-]|^\\d{15,}/.test(s)?\"'\":'')+s.replaceAll('\"','\"\"')+'\"'}).join(',')).join('\\r\\n')\n const a=document.createElement('a');a.download=shop+'-'+titles[page]+'.csv';a.href=URL.createObjectURL(new Blob(['\\uFEFF',csv],{type:'text/csv;charset=utf-8'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);return\n }\n if('shop'in b){shop=b.shop;panel=week=0}\n if('page'in b){ahead=false;page=+b.page;panel=week=0}\n if('week'in b){week=+b.week;panel=0}\n if('panel'in b)panel=+b.panel\n reset();scrollTo(0,0)\n})\ndocument.addEventListener('input',e=>{if(e.target.id==='query'){search=e.target.value;offset=0;list()}})\ndocument.addEventListener('change',e=>{if(e.target.id==='sku')sku=e.target.value;else if(e.target.id==='state')state=e.target.value;else return;offset=0;list()})\n$('sync').textContent='公开只读 · 马来西亚时间 · 每日 18:00 计划同步 · 上次成功 '+(synced?new Date(synced).toLocaleString('zh-CN',{timeZone:'Asia/Kuala_Lumpur'}):'等待首次同步')\ndraw()\nsetInterval(()=>{if(!document.hidden&&!$('dlg').open&&!search)location.reload()},900000)\n\r\n\r\n\r\n"
function shopName(value){
 const s=String(value||'').normalize('NFKC').replace(/\s/g,'')
 const m=['一店','二店'].filter((v,i)=>[/(?:一店|1店|店铺?一|店铺?1|[一1]号店|shop1|store1)/i,/(?:二店|2店|店铺?二|店铺?2|[二2]号店|shop2|store2)/i][i].test(s))
 return !s?'一店':m.length===1?m[0]:'未标注'
}
async function overview(env){
 const {pack,synced}=await env.DATA.get('snapshot','json')
 const d=JSON.parse(pack.records.rakan1real)
 const reports=Object.values(pack.files||{}).map(f=>({shop:shopName(f.title),title:f.title,start:f.start,end:f.end,cards:f.cards,panels:f.panels}))
 const json=JSON.stringify({d:{2:d[2],3:d[3],4:d[4],6:d[6],follow:d.follow,schedule:d.schedule},reports,synced}).replaceAll('<','\\u003c')
 const html=HEAD+json+'</script><script>'+APP+'</script></body></html>'
 return new Response(html,{headers:{'Content-Type':'text/html;charset=utf-8'}})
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
ok.add(r[0]);r[1]=id;r[2]=prod;r[4]=no;r[8]=date;r[9]=shopName(val("店铺归属"))
let links=[1,2,3,4,5,6].map(n=>val('视频链接'+n)).filter(t=>/https?:\/\//i.test(t))
const prevMeta=r[10]||{}
const authCount=new Set(val('授权码').match(/#[A-Za-z0-9_+\/=-]{40,}/g)||[]).size
const yes=v=>/^(true|是|已完成|已查|已发送|已发|1)$/i.test(v)
const chase=val('最后催发日期')
const chased=/^\d{13}$/.test(chase)?new Date(+chase+28800000).toISOString().slice(0,10):/^\d{4}-\d\d-\d\d$/.test(chase)?chase:''
const postedOn=links.length||authCount?prevMeta.postedOn||day():''
const failOn=date>='2026-12-21'&&age(date)>=30&&!postedOn?new Date(Date.parse(date)+30*86400000).toISOString().slice(0,10):''
r[10]={authCount,postedOn,checked:yes(val('已查物流')),script:yes(val('已发脚本')),chased,failed:prevMeta.t===date&&prevMeta.failed||failOn,t:date}

r[7]=String(r[7]).split('【飞书】')[0]+'【飞书】'+order+(links.length?'【已出片】'+links.join(' '):'');if(links.length){let w=(x.follow??={})[fkey(id)]??={};for(let u of links)(w.seen??={})[videoKey(u)]??=day()}
}
for(let r of x[3])if(r[0].startsWith('FSR-')&&!ok.has(r[0])&&!r[7].includes('【暂停催更】'))r[7]+='【暂停催更】'
review=held

updateContacts(x,rows);return x}
const ccKey=s=>String(s||'').trim().replace(/^@/,'').toLowerCase(),contactId=s=>'@'+ccKey(s),fkey=contactId,day=()=>new Date(Date.now()+28800000).toISOString().slice(0,10),age=t=>(Date.parse(day())-Date.parse(t))/86400000,videoKey=u=>String(u).match(/video\/(\d+)/)?.[1]||u

export {overview,mergeRows,feishu}


