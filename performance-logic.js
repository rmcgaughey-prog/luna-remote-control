// Display data comes from the session's native rulers. Source-relative
// transcriptions use nanoseconds and belong outside the timeline view.
globalThis.PerformanceLogic=(()=>{
  function rulerRows(collection,kind){
    return collection.items.flatMap(row=>{
      if(kind==='lyrics'&&row.transcribed)return [];
      const tick=row.location.value,text=(kind==='lyrics'?row.text:row.name).value;
      if(!Number.isSafeInteger(tick)||typeof text!=='string'||!text.trim())return [];
      return [{id:row.id,tick,text,length:kind==='lyrics'?row.length.value:undefined}];
    }).sort((a,b)=>a.tick-b.tick);
  }

  function neighbors(rows,tick){
    let left=0,right=rows.length;
    while(left<right){
      const middle=Math.floor((left+right)/2);
      if(rows[middle].tick<=tick)left=middle+1;
      else right=middle;
    }
    return {current:rows[left-1],next:rows[left],index:left};
  }

  function frame(session,rows,mode,countdown,punch){
    const t=session.transport,tick=t.tick, timeline=session.musical.timeline;
    const position=timeline.barBeat(tick),section=neighbors(rows.sections,tick);
    const items=neighbors(rows[mode],tick);
    let current=items.current;
    if(mode==='lyrics'&&current?.length>0&&tick>=current.tick+current.length)current=undefined;
    const targets={
      sections:section.next,
      punch:punch?.find(point=>point.tick>tick),
      bars:{text:'Bar '+(position.bar+1),tick:timeline.tickAt({bar:position.bar+1})}
    };
    const target=targets[countdown];
    const speed=t.enableTempoPercent.value===true&&t.tempoPercent.value>0?t.tempoPercent.value/100:1;
    const seconds=target&&timeline.tempoLoaded?Math.max(0,(timeline.seconds(target.tick)-timeline.seconds(tick))/speed):undefined;
    const upcoming=rows[mode].slice(items.index,items.index+4);
    return {position,section:section.current,current,upcoming,target,seconds};
  }

  function tapTempo(taps){
    if(taps.length<2)return undefined;
    const intervals=taps.slice(1).map((time,i)=>time-taps[i]).sort((a,b)=>a-b);
    const middle=Math.floor(intervals.length/2);
    const period=intervals.length%2?intervals[middle]:(intervals[middle-1]+intervals[middle])/2;
    if(period>=180&&period<=2000)return Math.round(60000/period*10)/10;
  }

  return {rulerRows,neighbors,frame,tapTempo};
})();
