(() => {
  "use strict";
  let W = 1200, H = 900;
  const WIN_AT = 95, BRUSH = 38;
  const IDLE_BEFORE_RESTORE = 7000;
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
  let originalSnow = null, originalSnowCanvas = null, totalSnowPixels = 0, cleared = 0, lastProgress = -1;
  let flakesList = [], animationId = 0;
  let idleTimer = 0, restoreFrame = 0, restoreLastTime = 0, restoreProgressTime = 0;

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

  // Load the authored map and matching transparent snow mask.
  function loadLayer(src){
    return new Promise((resolve,reject)=>{
      const img=new Image();
      img.fetchPriority="high";
      img.decoding="async";
      img.onload=()=>resolve(img);
      img.onerror=()=>reject(new Error("Не удалось загрузить "+src));
      img.src=src;
    });
  }
  async function initializeMap(){
    try{
      const [mapImage,snowImage]=await Promise.all([
        loadLayer("source/map.png"),
        loadLayer("source/snow.png")
      ]);
      if(mapImage.naturalWidth!==snowImage.naturalWidth || mapImage.naturalHeight!==snowImage.naturalHeight){
        throw new Error("Размеры карты и снежной маски должны полностью совпадать");
      }
      W=mapImage.naturalWidth;
      H=mapImage.naturalHeight;
      [baseCanvas,snowCanvas].forEach(canvas=>{
        canvas.width=W;canvas.height=H;
        canvas.style.width=W+"px";canvas.style.height=H+"px";
      });
      world.style.width=W+"px";
      world.style.height=H+"px";
      base.clearRect(0,0,W,H);
      base.drawImage(mapImage,0,0,W,H);
      snow.clearRect(0,0,W,H);
      // The snow layer is transparent PNG: its alpha channel defines what can be cleared.
      snow.drawImage(snowImage,0,0);
      originalSnow=snow.getImageData(0,0,W,H);
      originalSnowCanvas=document.createElement("canvas");
      originalSnowCanvas.width=W;originalSnowCanvas.height=H;
      originalSnowCanvas.getContext("2d").putImageData(originalSnow,0,0);
      // Count one pixel out of four; progress uses the same sampling density while playing.
      totalSnowPixels=0;
      const data=originalSnow.data;
      for(let i=3;i<data.length;i+=16)if(data[i]>20)totalSnowPixels++;
      cleared=0;
      updateProgress(true);
      renderWorld();
      const playButton=document.getElementById("play-button");
      playButton.disabled=false;
      playButton.textContent="Играть →";
    }catch(error){
      console.error(error);
      hint.textContent="Не удалось загрузить карту или слой снега";
      document.getElementById("play-button").disabled=true;
      document.getElementById("play-button").textContent="Ошибка загрузки карты";
    }
  }
  function updateProgress(force=false){
    const pct=totalSnowPixels?Math.min(100,Math.round(cleared/totalSnowPixels*100)):0;
    if(force||pct!==lastProgress){lastProgress=pct;progressValue.textContent=pct+"%";progressFill.style.width=pct+"%"}
    if(started&&!won&&pct>=WIN_AT){won=true;document.getElementById("result-value").textContent=pct+"%";winModal.classList.remove("hidden")}
  }
  function stopSnowRestore(){
    clearTimeout(idleTimer);idleTimer=0;
    if(restoreFrame)cancelAnimationFrame(restoreFrame);
    restoreFrame=0;restoreLastTime=0;
  }
  function scheduleSnowRestore(){
    stopSnowRestore();
    if(!started||won||!originalSnowCanvas)return;
    idleTimer=setTimeout(()=>{
      idleTimer=0;restoreLastTime=0;restoreProgressTime=0;
      restoreFrame=requestAnimationFrame(restoreSnowFrame);
    },IDLE_BEFORE_RESTORE);
  }
  function registerActivity(){
    stopSnowRestore();
    if(started&&!won&&!pointer)scheduleSnowRestore();
  }
  function restoreSnowFrame(now){
    if(!started||won||!originalSnowCanvas){stopSnowRestore();return;}
    if(!restoreLastTime){restoreLastTime=now;restoreFrame=requestAnimationFrame(restoreSnowFrame);return;}
    if(now-restoreLastTime<66){restoreFrame=requestAnimationFrame(restoreSnowFrame);return;}
    const dt=Math.min(100,now-restoreLastTime);restoreLastTime=now;
    const blend=1-Math.pow(1-0.18,dt/1000);
    // Blend pixel alpha directly toward the pristine mask. This avoids
    // browser compositing differences when the source mask has transparency.
    const current=snow.getImageData(0,0,W,H);
    const currentData=current.data,originalData=originalSnow.data;
    for(let i=3;i<currentData.length;i+=4){
      const targetAlpha=originalData[i],currentAlpha=currentData[i];
      if(targetAlpha>currentAlpha){
        // ImageData RGB is un-premultiplied: restore original color
        // immediately, and animate only alpha. Blending RGB too makes
        // returning snow look washed out and translucent.
        currentData[i-3]=originalData[i-3];
        currentData[i-2]=originalData[i-2];
        currentData[i-1]=originalData[i-1];
        const gap=targetAlpha-currentAlpha;
        // Exponential blending approaches the target asymptotically; snap tiny
        // remaining differences to the exact source alpha so the mask fully restores.
        currentData[i]=gap<=2?targetAlpha:currentAlpha+gap*blend;
      }
    }
    snow.putImageData(current,0,0);
    if(now-restoreProgressTime>=350){recalcProgress(true);restoreProgressTime=now;}
    restoreFrame=requestAnimationFrame(restoreSnowFrame);
  }
  function restoreSnow(){
    stopSnowRestore();
    if(originalSnow)snow.putImageData(originalSnow,0,0);
    cleared=0;won=false;updateProgress(true);
  }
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
  function getMapScale(){
    const rect=viewport.getBoundingClientRect();
    return Math.max(rect.width/W,rect.height/H)*1.25;
  }
  function clampOffset(x,y){
    const rect=viewport.getBoundingClientRect();
    const scale=getMapScale();
    const sw=W*scale,sh=H*scale;
    const maxX=Math.max(0,(sw-rect.width)/2),maxY=Math.max(0,(sh-rect.height)/2);
    return {x:Math.max(-maxX,Math.min(maxX,x)),y:Math.max(-maxY,Math.min(maxY,y))};
  }
  function renderWorld(){world.style.transform=`translate(calc(-50% + ${offset.x}px),calc(-50% + ${offset.y}px)) scale(${getMapScale()})`}
  function pointOnMap(e){
    const r=viewport.getBoundingClientRect(),scale=getMapScale();
    return {x:(e.clientX-r.left-r.width/2-offset.x)/scale+W/2,y:(e.clientY-r.top-r.height/2-offset.y)/scale+H/2};
  }
  function eraseAt(p){
    snow.save();snow.globalCompositeOperation="destination-out";snow.lineCap="round";snow.lineJoin="round";snow.lineWidth=BRUSH*2;
    snow.beginPath();snow.arc(p.x,p.y,BRUSH,0,Math.PI*2);snow.fill();snow.restore();
    // Count remaining opaque mask pixels at a modest sampling interval.
    recalcProgress();
  }
  let progressTick=0;
  function recalcProgress(force=false){
    if(!force&&progressTick++%3!==0)return;
    const d=snow.getImageData(0,0,W,H).data;let remaining=0;
    for(let i=3;i<d.length;i+=16)if(d[i]>20)remaining++;
    cleared=Math.max(0,totalSnowPixels-Math.min(totalSnowPixels,remaining));
    updateProgress();
  }
  function onPointerDown(e){
    if(!started||won)return;stopSnowRestore();e.preventDefault();viewport.setPointerCapture(e.pointerId);
    pointer={id:e.pointerId,x:e.clientX,y:e.clientY,last:pointOnMap(e)};
    startOffset={...offset};
    if(mode==="shovel"){eraseAt(pointer.last)}
    else { viewport.style.cursor="none"; }
  }
  function onPointerMove(e){
    if(!pointer||pointer.id!==e.pointerId)return;stopSnowRestore();e.preventDefault();
    if(mode==="hand"){
      offset=clampOffset(startOffset.x+e.clientX-pointer.x,startOffset.y+e.clientY-pointer.y);renderWorld();
    }else{
      const p=pointOnMap(e);snow.save();snow.globalCompositeOperation="destination-out";snow.lineCap="round";snow.lineJoin="round";snow.lineWidth=BRUSH*2;
      snow.beginPath();snow.moveTo(pointer.last.x,pointer.last.y);snow.lineTo(p.x,p.y);snow.stroke();snow.restore();
      pointer.last=p;recalcProgress();
    }
  }
  function onPointerUp(e){if(pointer&&pointer.id===e.pointerId){pointer=null;if(mode==="hand")viewport.style.cursor="none";scheduleSnowRestore()}}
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
  document.getElementById("hand-tool").addEventListener("click",()=>{setMode("hand");registerActivity()});
  document.getElementById("shovel-tool").addEventListener("click",()=>{setMode("shovel");registerActivity()});
  document.getElementById("play-button").addEventListener("click",()=>{started=true;startModal.classList.add("hidden");setMode("hand");scheduleSnowRestore()});
  document.getElementById("replay-button").addEventListener("click",()=>{restoreSnow();offset={x:0,y:0};renderWorld();winModal.classList.add("hidden");started=true;setMode("hand");scheduleSnowRestore()});
  viewport.addEventListener("pointerdown",onPointerDown);
  viewport.addEventListener("pointermove",onPointerMove);
  viewport.addEventListener("pointerup",onPointerUp);
  viewport.addEventListener("pointercancel",onPointerUp);
  viewport.addEventListener("lostpointercapture",onPointerUp);
  window.addEventListener("blur",()=>{pointer=null});
  window.addEventListener("resize",()=>{renderWorld();resizeFlakes()});
  const playButton=document.getElementById("play-button");
  playButton.disabled=true;
  playButton.textContent="Загружаем карту…";
  setMode("hand");resizeFlakes();animateFlakes();initializeMap();
  // Keep the decorative animation lightweight when the tab is hidden.
  document.addEventListener("visibilitychange",()=>{if(document.hidden){cancelAnimationFrame(animationId)}else{animateFlakes()}});
})();