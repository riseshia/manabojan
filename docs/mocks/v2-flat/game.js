const actions=$('#actions'), tabs=[...document.querySelectorAll('nav button')]
let mode, cards, options, pick, hover, shift=false, focusIndex
function renderTable(scene){
 const rivers=scene.rivers.map(tiles)
 const remaining=70-rivers.flat().length-(mode===0?1:0)
 $('#round').innerHTML=r('東一局').replace('<ruby>','<strong><ruby>')+'</strong><br>残り<b>'+remaining+'</b>枚'+(mode?'':'<br><i class="stick"></i> 1000')
 $('#dora').innerHTML=r('ドラ表示牌')+'<div class="row">'+face(scene.dora)+face('back').repeat(4)+'</div>'
 // Clockwise draw order ends on the right. The final seven stacks form the dead wall.
 const table=$('#table')
 table.innerHTML=''
 const labels=[[64,601],[43,545],[866,4],[1142,516]]
 for(let side=0;side<4;side++){
   const wind=(scene.self+4-side)%4
   const reach=!mode&&wind===2
   const [x,y]=labels[side]
   const river=rivers[wind].map((t,i)=>face(t+(reach&&i===5?'*':''),'r'+wind+'-'+i)).join('')
   let wall=''
   for(let i=0;i<17;i++){
     const stack=[51,34,17,0][side]+i
     wall+='<span>'+(stack*2<remaining+14?(stack===2?face(scene.dora,'indicator'):'<i class="tile"></i>'):'')+'</span>'
   }
   table.insertAdjacentHTML('beforeend',`
    <div class="label" style="left:${x}px;top:${y}px">${r('東南西北'[wind]+'家')}　${side?'CPU':'あなた'}${reach?'<em>リーチ</em>':''}</div>
    <div class="seat ${side%2?'flank':''}" style="transform:rotate(${90*side}deg)">
    <div class="score row ${reach?'W':side===0?'M':wind===0?'E':''}"><b>${'東南西北'[wind]}</b>${reach?24000:25000}</div>
    <div class="river">${river}</div><div class="wall">${wall}</div>
    ${side?'<div class="back">'+ '<i class="tile"></i>'.repeat(13)+'</div>':''}</div>`)
 }
 $('#indicator').classList.add('indicator')
 if(mode)$('#r'+scene.last+'-5').classList.add('latest')
}
function label(o){
 if(!o.cut)return 'スルー'
 return (mode?(mode===1?'ポン':'チー '+pictures(o.use))+' → ':'')+face(o.cut)+' 切り'
}
function start(index){
 mode=index
 pick=hover=null
 answer.hidden=true
 $("#toggle span").textContent="解説を見る"
 tabs.forEach((b,i)=>b.classList.toggle('active',i===mode))
 const scene=scenes[mode]
 cards=tiles(scene.hand)
 options=ranks[mode]
 renderTable(scene)
 hand.classList.toggle('draw',!mode)
 hand.innerHTML=cards.map(t=>mode?'<span>'+face(t)+'</span>':'<button aria-label="'+names[t]+'">'+face(t)+'</button>').join('')
 actions.innerHTML=mode?options.filter(o=>o.use).sort((a,b)=>a.use.localeCompare(b.use)).concat(options.filter(o=>!o.use)).map(o=>
   '<button data-index="'+options.indexOf(o)+'">'+(mode===2?label(o).replace(' 切り',''):label(o))+'</button>').join(''):''
 for(const [idx,b] of [...(mode?actions:hand).children].entries()){
   const i=mode?Number(b.dataset.index):idx
   b.onclick=()=>{
     $('.picked')?.classList.remove('picked')
     pick=pick===i?null:i
     b.classList.toggle('picked',pick===i)
     if(!answer.hidden)show()
     preview()
   }
   b.onmouseenter=e=>{hover=i;shift=e.shiftKey;preview()}
   b.onmouseleave=()=>{hover=null;preview()}
 }
 preview()
}
function mark(o){
 if(!o?.use)return
 const used=tiles(o.use)
 cards.forEach((t,i)=>{
   if(used.includes(t)){
     used.splice(used.indexOf(t),1)
     hand.children[i].classList.add('used')
   }
 })
 hand.children[cards.indexOf(o.cut)].classList.add('cut')
}
const warning=()=>'<div class="warn">'+r('チーすると役なしでアガれない')+'<br><small>'+r('海底などの偶然役を除き、ロンもツモも不可')+'</small></div>'
function preview(){
 document.querySelectorAll('.lit,.used,.cut').forEach(el=>el.classList.remove('lit','used','cut'))
 const active=shift&&hover!==null
 peek.hidden=!active
 answer.style.visibility=active?'hidden':''
 if(!active&&answer.hidden)return
 const o=options[active?hover:focusIndex]
 const t=active?cards[hover]:o.cut
 const [pro,con,missing,id]=mode?[o.pro,o.con]:discard[t]
 if(id)$('#'+id).classList.add('lit')
 if(mode)mark(o)
 if(!active)return
 const anchor=mode?actions.querySelector('[data-index="'+hover+'"]'):hand.children[hover]
 const box=anchor.getBoundingClientRect(), frame=board.getBoundingClientRect()
 const center=(box.left+box.width/2-frame.left)*1280/frame.width
 peek.style.left=(mode?18:Math.max(8,Math.min(679,center-197)))+'px'
 peek.style.bottom=mode?'251px':'174px'
 peek.innerHTML='<b>'+(mode?label(o):face(t)+' '+r(names[t]+'切り'))+'</b>'+
   (mode===2&&o.use?warning():'')+
   '<div><b class="mint" aria-label="メリット">＋</b> '+r(pro)+'</div><div><b class="gold" aria-label="デメリット">−</b> '+r(con)+'</div>'+
   (missing?'<div class="gold">'+r('西家に'+missing+(missing.endsWith('も')?'':'が')+'通っていない')+'</div>':'')
}
function show(){
 const chosen=pick===null?'':mode?label(options[pick]):face(cards[pick])
 const o=options[focusIndex]
 answer.innerHTML='<button class="close" aria-label="閉じる" onclick="toggleAnswer()">×</button><b>推奨順位</b>'+
   (chosen?'　あなたの選択 '+chosen:'')+
   (mode===2?warning():'')+
   options.map((a,i)=>`<button class="option ${i===focusIndex?'active':''}" onclick="focusIndex=${i};show();preview()"><b>推奨${a.rank}位${!mode&&i?'（仮）':''}</b>${mode?'<small>'+r(a.info)+'</small>':''}${label(a)}<span class="reason">${mode?'<span aria-label="メリット">＋</span>'+r(a.gain)+'　<span aria-label="デメリット">−</span>'+r(a.loss):r(a.why)}</span></button>`).join('')+
   (!mode?r(o.info)+'<details><summary>テンパイ後の押し引き</summary>'+r('2索を押すかどうかをそこで決め直します。リーチしてロンなら、タンヤオが付けば7700点、9萬を引くと3900点です。')+'</details>':
    mode===1?r('ドラの8索が2枚あります。白は残り1枚です。'):'')
}
function toggleAnswer(){
 answer.hidden=!answer.hidden
 $("#toggle span").textContent=answer.hidden?"解説を見る":"解説を閉じる"
 for(const [i,b] of [...hand.children].entries()){
   delete b.dataset.mark
   if(!mode&&!answer.hidden){
     const o=options.find(a=>a.cut===cards[i])
     if(o)b.dataset.mark=o.rank
   }
 }
 if(!answer.hidden){focusIndex=0;shift=false;show();answer.scrollTop=0}
 preview()
}
tabs.forEach((b,i)=>{b.innerHTML=r(b.textContent);b.onclick=()=>start(i)})
$('#toggle').onclick=toggleAnswer
$('#ruby').onclick=e=>e.currentTarget.setAttribute('aria-pressed',board.classList.toggle('read'))
onkeydown=e=>{
 if(e.code==='Space'){e.preventDefault();if(!e.repeat)toggleAnswer()}
 if(e.key==='Shift'&&!e.repeat){shift=true;preview()}
}
onkeyup=e=>{if(e.key==='Shift'){shift=false;preview()}}
onblur=()=>{shift=false;preview()}
start(0)
