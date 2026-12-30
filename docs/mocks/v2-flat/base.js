const board=$('main'), hand=$('#hand'), answer=$('#answer'), peek=$('#peek');
function resize(){
 const s=Math.min(innerWidth/1280,innerHeight/720);
 board.style.cssText=`transform:scale(${s});left:${(innerWidth-1280*s)/2}px;top:${(innerHeight-720*s)/2}px`;
}
onresize=resize;resize();
function face(t,id=''){
 const [n,s]=t;
 const file=t==='back'?'Back':s==='z'?['','Ton','Nan','Shaa','Pei','Haku','Hatsu','Chun'][n]:{m:'Man',p:'Pin',s:'Sou'}[s]+(n==='0'?'5-Dora':n);
 const html=`<i class="tile" ${id ? `id="${id}"` : ""} style="--art:url(../assets/tiles/${file}.svg)"></i>`;
 return t.endsWith('*')?'<div class="side">'+html+'</div>':html;
}
