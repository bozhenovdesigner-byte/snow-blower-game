(() => {
  "use strict";
  const W = 1200, H = 900, WIN_AT = 80, BRUSH = 38;
  const frame = document.getElementById("game-frame");
  const viewport = document.getElementById("scene-viewport");
  const world = document.getElementById("map-world");
  const baseCanvas = document.getElementById("map-canvas");
  const snowCanvas = document.getElementById("snow-canvas");
  const flakesCanvas = document.getElementById("flakes-canvas");
  const base = baseCanvas.getContext("2d");
  const snow = snowCanvas.getContext("2d", {willReadFrequently:true});
  const flakes = flakesCanvas.getContext("2d");
  const progressValue = document.getElementById("progress-value");
  const progressFill = document.getElementById("progress-fill");
  const startModal = document.getElementById("start-modal");
  const winModal = document.getElementById("win-modal");
  const hint = document.getElementById("tool-hint");
  let mode = "hand", started = false, won = false;
  let pointer = null, offset = {x:0,y:0}, startOffset = {x:0,y:0};
  let originalSnow = null, totalSnowPixels = 0, cleared = 0, lastProgress = -1;
  let flakesList = [], animationId = 0;

  // Desktop-only artwork cursor: more reliable than native PNG cursors, which browsers may reject when oversized.
  const customCursor = document.createElement("img");
  customCursor.className = "game-cursor";
  customCursor.alt = "";
  customCursor.setAttribute("aria-hidden", "true");
  document.body.appendChild(customCursor);
  const desktopPointer = window.matchMedia("(hover: hover) and (pointer: fine)");
  function updateCustomCursor(e){
    if(!desktopPointer.matches || !started || won) return;
    customCursor.src = mode === "hand" ? "source/hand.png" : "source/lopata.png";
    customCursor.classList.add("visible");
    customCursor.classList.toggle("cursor-shovel", mode === "shovel");
    customCursor.style.left = e.clientX + "px";
    customCursor.style.top = e.clientY + "px";
  }
  viewport.addEventListener("pointerenter", updateCustomCursor);
  viewport.addEventListener("pointermove", updateCustomCursor);
  viewport.addEventListener("pointerleave", ()=>customCursor.classList.remove("visible"));
  window.addEventListener("blur", ()=>customCursor.classList.remove("visible"));

  // Temporary procedural city map. Replace these drawing functions with aligned map images later.
  function roundedRect(ctx,x,y,w,h,r,fill,stroke){
    ctx.beginPath();ctx.roundRect(x,y,w,h,r);if(fill){ctx.fillStyle=fill;ctx.fill()}if(stroke){ctx.strokeStyle=stroke;ctx.stroke()}
  }
  function road(ctx, points, width=112){
    ctx.beginPath();ctx.moveTo(points[0][0],points[0][1]);for(let i=1;i<points.length;i++)ctx.lineTo(points[i][0],points[i][1]);
    ctx.lineCap="round";ctx.lineJoin="round";ctx.strokeStyle="#b9c9cc";ctx.lineWidth=width+20;ctx.stroke();
    ctx.strokeStyle="#687f89";ctx.lineWidth=width;ctx.stroke();
    ctx.strokeStyle="#91a5aa";ctx.lineWidth=2;ctx.setLineDash([17,17]);ctx.stroke();ctx.setLineDash([]);
  }
  function drawBase(){
    base.clearRect(0,0,W,H);
    base.fillStyle="#dce8e4";base.fillRect(0,0,W,H);
    // Snowy green spaces and courtyards
    for(let i=0;i<13;i++){
      const x=35+(i%4)*300+(i%2)*18,y=35+Math.floor(i/4)*270;
      roundedRect(base,x,y,220,175,25,i%3===0?"#c5d8ce":"#cbded4");
      for(let j=0;j<7;j++){
        const tx=x+25+(j%4)*48,ty=y+25+Math.floor(j/4)*75;
        base.fillStyle="#8cae9e";base.beginPath();base.arc(tx,ty,17+(j%3)*3,0,Math.PI*2);base.fill();
        base.fillStyle="#edf5ed";base.beginPath();base.arc(tx-4,ty-5,13,0,Math.PI*2);base.fill();
        base.fillStyle="#8b9b8e";base.fillRect(tx-2,ty+7,4,14);
      }
    }
    // Building footprints
    const buildings=[[75,80,115,75],[390,58,150,95],[760,65,155,90],[1010,95,125,110],[75,360,135,105],[420,355,150,105],[770,380,145,105],[1030,390,110,95],[80,690,155,115],[430,680,130,100],[770,700,160,105],[1030,690,110,120]];
    buildings.forEach((b,i)=>{
      const [x,y,w,h]=b;roundedRect(base,x+7,y+9,w,h,10,"#b8cbd0");
      roundedRect(base,x,y,w,h,9,i%2?"#d5e1e2":"#cbdadc","#a8bec3");
      base.fillStyle="#8da8b0";for(let yy=y+18;yy<y+h-8;yy+=25)for(let xx=x+15;xx<x+w-8;xx+=27){base.fillRect(xx,yy,10,8)}
      base.fillStyle="#f5fbf8";base.fillRect(x+4,y+4,w-8,5);
    });
    // Streets and connecting lanes
    road(base,[[-40,285],[1240,285]],116);
    road(base,[[-40,590],[1240,590]],106);
    road(base,[[300,-40],[300,940]],100);
    road(base,[[690,-40],[690,940]],112);
    road(base,[[980,-40],[980,940]],92);
    road(base,[[0,800],[210,740],[410,800],[620,755],[830,820],[1200,760]],78);
    // Sidewalk edges and crossings
    base.strokeStyle="#eef4f1";base.lineWidth=8;base.setLineDash([18,12]);
    [[0,226,1200,226],[0,344,1200,344],[0,535,1200,535],[0,644,1200,644]].forEach(a=>{base.beginPath();base.moveTo(a[0],a[1]);base.lineTo(a[2],a[3]);base.stroke()});
    base.setLineDash([]);
    for(let x=255;x<340;x+=16){base.fillStyle="#dbe9e8";base.fillRect(x,260,8,50);base.fillRect(x,565,8,48)}
    // Park details, parked cars and tiny street furniture
    for(let i=0;i<10;i++){
      const x=45+i*116,y=i%2?250:560;
      roundedRect(base,x,y,34,17,6,i%2?"#9eb7c0":"#d4a879");
      base.fillStyle="#526c7a";base.beginPath();base.arc(x+8,y+17,4,0,7);base.arc(x+27,y+17,4,0,7);base.fill();
    }
    base.fillStyle="#6c8c91";base.font="bold 19px Manrope, sans-serif";base.fillText("ПЕТРОЗАВОДСК",420,465);
    base.font="12px Manrope, sans-serif";base.fillText("ЗИМНЯЯ СМЕНА · ТЕСТОВАЯ КАРТА",420,486);
  }
  function drawSnow(){
    snow.clearRect(0,0,W,H);
    // Snow covers roads and sidewalks only; transparent gaps leave courtyards and buildings visible.
    snow.fillStyle="#f8fdff";
    const paths=[
      [[-40,285],[1240,285]], [[-40,590],[1240,590]],
      [[300,-40],[300,940]], [[690,-40],[690,940]], [[980,-40],[980,940]],
      [[0,800],[210,740],[410,800],[620,755],[830,820],[1200,760]]
    ];
    paths.forEach((p,i)=>{
      snow.beginPath();snow.moveTo(p[0][0],p[0][1]);for(let j=1;j<p.length;j++)snow.lineTo(p[j][0],p[j][1]);
      snow.lineCap="round";snow.lineJoin="round";snow.lineWidth=[94,86,80,90,72,60][i];snow.strokeStyle="#f7fcff";snow.stroke();
    });
    // Sidewalk bands alongside the main roads
    snow.fillStyle="#f7fcff";
    [[0,218,1200,16],[0,336,1200,16],[0,527,1200,16],[0,636,1200,16]].forEach(r=>snow.fillRect(...r));
    originalSnow = snow.getImageData(0,0,W,H);
    totalSnowPixels = 0;
    const d=originalSnow.data;for(let i=3;i<d.length;i+=4)if(d[i]>20)totalSnowPixels++;
    cleared=0;updateProgress(true);
  }
  function updateProgress(force=false){
    const pct=totalSnowPixels?Math.min(100,Math.round(cleared/totalSnowPixels*100)):0;
    if(force||pct!==lastProgress){lastProgress=pct;progressValue.textContent=pct+"%";progressFill.style.width=pct+"%"}
    if(started&&!won&&pct>=WIN_AT){won=true;document.getElementById("result-value").textContent=pct+"%";winModal.classList.remove("hidden")}
  }
  function restoreSnow(){if(originalSnow)snow.putImageData(originalSnow,0,0);cleared=0;won=false;updateProgress(true)}
  function setMode(next){
    mode=next;
    customCursor.src = mode === "hand" ? "source/hand.png" : "source/lopata.png";
    customCursor.classList.toggle("cursor-shovel", mode === "shovel");
    document.getElementById("hand-tool").classList.toggle("active",mode==="hand");
    document.getElementById("shovel-tool").classList.toggle("active",mode==="shovel");
    document.getElementById("hand-tool").setAttribute("aria-pressed",String(mode==="hand"));
    document.getElementById("shovel-tool").setAttribute("aria-pressed",String(mode==="shovel"));
    hint.textContent=mode==="hand"?"Перетаскивай карту одним пальцем":"Веди лопатой по снегу — улица станет чище";
    viewport.style.cursor=desktopPointer.matches?"none":(mode==="hand"?"grab":"crosshair");
  }
  function clampOffset(x,y){
    const rect=viewport.getBoundingClientRect();
    const scale=Math.max(rect.width/W,rect.height/H);
    const sw=W*scale,sh=H*scale;
    const maxX=Math.max(0,(sw-rect.width)/2),maxY=Math.max(0,(sh-rect.height)/2);
    return {x:Math.max(-maxX,Math.min(maxX,x)),y:Math.max(-maxY,Math.min(maxY,y))};
  }
  function renderWorld(){world.style.transform=`translate(calc(-50% + ${offset.x}px),calc(-50% + ${offset.y}px)) scale(${Math.max(viewport.clientWidth/W,viewport.clientHeight/H)})`}
  function pointOnMap(e){
    const r=viewport.getBoundingClientRect(),scale=Math.max(r.width/W,r.height/H);
    return {x:(e.clientX-r.left-r.width/2-offset.x)/scale+W/2,y:(e.clientY-r.top-r.height/2-offset.y)/scale+H/2};
  }
  function eraseAt(p){
    snow.save();snow.globalCompositeOperation="destination-out";snow.lineCap="round";snow.lineJoin="round";snow.lineWidth=BRUSH*2;
    snow.beginPath();snow.arc(p.x,p.y,BRUSH,0,Math.PI*2);snow.fill();snow.restore();
    // Count remaining opaque mask pixels at a modest sampling interval.
    recalcProgress();
  }
  let progressTick=0;
  function recalcProgress(){
    if(progressTick++%3!==0)return;
    const d=snow.getImageData(0,0,W,H).data;let remaining=0;
    for(let i=3;i<d.length;i+=16)if(d[i]>20)remaining++;
    const sampledTotal=Math.max(1,Math.ceil(totalSnowPixels/4));
    cleared=Math.max(0,totalSnowPixels-Math.min(totalSnowPixels,remaining*4));
    updateProgress();
  }
  function onPointerDown(e){
    if(!started||won)return;e.preventDefault();viewport.setPointerCapture(e.pointerId);
    pointer={id:e.pointerId,x:e.clientX,y:e.clientY,last:pointOnMap(e)};
    startOffset={...offset};
    if(mode==="shovel"){eraseAt(pointer.last)}
    else { viewport.style.cursor="none"; }
  }
  function onPointerMove(e){
    if(!pointer||pointer.id!==e.pointerId)return;e.preventDefault();
    if(mode==="hand"){
      offset=clampOffset(startOffset.x+e.clientX-pointer.x,startOffset.y+e.clientY-pointer.y);renderWorld();
    }else{
      const p=pointOnMap(e);snow.save();snow.globalCompositeOperation="destination-out";snow.lineCap="round";snow.lineJoin="round";snow.lineWidth=BRUSH*2;
      snow.beginPath();snow.moveTo(pointer.last.x,pointer.last.y);snow.lineTo(p.x,p.y);snow.stroke();snow.restore();
      pointer.last=p;recalcProgress();
    }
  }
  function onPointerUp(e){if(pointer&&pointer.id===e.pointerId){pointer=null;if(mode==="hand")viewport.style.cursor="none"}}
  function resizeFlakes(){
    const r=viewport.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2);
    flakesCanvas.width=Math.round(r.width*dpr);flakesCanvas.height=Math.round(r.height*dpr);
    flakesCanvas.style.width=r.width+"px";flakesCanvas.style.height=r.height+"px";
    flakes.setTransform(dpr,0,0,dpr,0,0);
    flakesList=Array.from({length:42},()=>({x:Math.random()*r.width,y:Math.random()*r.height,r:1+Math.random()*2.2,s:.45+Math.random()*1.1,drift:(Math.random()-.5)*.5}));
  }
  function animateFlakes(){
    const w=flakesCanvas.clientWidth,h=flakesCanvas.clientHeight;flakes.clearRect(0,0,w,h);
    flakes.fillStyle="rgba(255,255,255,.78)";
    for(const f of flakesList){flakes.beginPath();flakes.arc(f.x,f.y,f.r,0,Math.PI*2);flakes.fill();f.y+=f.s;f.x+=f.drift;if(f.y>h+5){f.y=-5;f.x=Math.random()*w}if(f.x>w+5)f.x=-5;if(f.x< -5)f.x=w+5}
    animationId=requestAnimationFrame(animateFlakes);
  }
  document.getElementById("hand-tool").addEventListener("click",()=>setMode("hand"));
  document.getElementById("shovel-tool").addEventListener("click",()=>setMode("shovel"));
  document.getElementById("play-button").addEventListener("click",()=>{started=true;startModal.classList.add("hidden");setMode("hand")});
  document.getElementById("replay-button").addEventListener("click",()=>{restoreSnow();offset={x:0,y:0};renderWorld();winModal.classList.add("hidden");started=true;setMode("hand")});
  viewport.addEventListener("pointerdown",onPointerDown);
  viewport.addEventListener("pointermove",onPointerMove);
  viewport.addEventListener("pointerup",onPointerUp);
  viewport.addEventListener("pointercancel",onPointerUp);
  viewport.addEventListener("lostpointercapture",onPointerUp);
  window.addEventListener("blur",()=>{pointer=null});
  window.addEventListener("resize",()=>{renderWorld();resizeFlakes()});
  drawBase();drawSnow();setMode("hand");renderWorld();resizeFlakes();animateFlakes();
  // Keep the decorative animation lightweight when the tab is hidden.
  document.addEventListener("visibilitychange",()=>{if(document.hidden){cancelAnimationFrame(animationId)}else{animateFlakes()}});
})();