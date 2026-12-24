// Remote arrangement view and native, piece-aware clip edits.
class RemoteTimeline {
  constructor(options) {
    this.options=options;
    this.$=id=>document.getElementById(id);
    this.canvas=this.$('timeline-canvas');
    this.ctx=this.canvas.getContext('2d');
    this.waves=new Luna.Waveforms({maxPages:256});
    this.bankSize=6;
    this.rulerHeight=38;
    this.rowHeight=75;
    this.labelWidth=90;
    this.session=null;
    this.sessionId='';
    this.start=0;
    this.bank=0;
    this.cursor=0;
    this.selection=null;
    this.scene=null;
    this.ticket=0;
    this.drawFrame=0;
    this.loading=false;
    this.pending=false;
    this.laneWatches=new Map();
    this.clipboard=null;
    this.destinationId='';
    this.quantize=new RemoteQuantize(this);
    this.advanced=new RemoteAdvanced(this);
    this.$('timeline-prev').addEventListener('click',()=>this.changeBank(-1));
    this.$('timeline-next').addEventListener('click',()=>this.changeBank(1));
    this.$('timeline-search').addEventListener('input',()=>{this.bank=0;this.refreshLanes();});
    this.$('timeline-zoom').addEventListener('change',()=>{this.start=Math.max(0,this.cursor-this.span()/3);this.schedule();});
    this.$('timeline-back').addEventListener('click',()=>this.page(-1));
    this.$('timeline-forward').addEventListener('click',()=>this.page(1));
    this.$('timeline-follow').addEventListener('click',()=>{
      const button=this.$('timeline-follow');
      button.setAttribute('aria-pressed',String(button.getAttribute('aria-pressed')!=='true'));
      this.placePlayhead();
    });
    this.$('timeline-playhead-button').addEventListener('click',()=>{
      this.cursor=this.playheadTick();
      this.start=Math.max(0,this.cursor-this.span()/4);
      this.schedule();
    });
    this.$('timeline-snap').addEventListener('change',()=>this.renderControls());
    this.$('timeline-modifier').addEventListener('change',()=>this.schedule());
    this.$('timeline-mode').addEventListener('change',()=>{this.cancelGesture();this.schedule();});
    this.$('timeline-cursor-form').addEventListener('submit',event=>{
      event.preventDefault();
      try{
        this.cursor=RemoteLogic.navigationTick(this.session,'bar',this.$('timeline-cursor-input').value);
        if(!this.scene||this.cursor<this.scene.start||this.cursor>this.scene.end)this.start=Math.max(0,this.cursor-this.span()/4);
        this.$('timeline-cursor-input').value='';
        this.$('timeline-follow').setAttribute('aria-pressed','false');
        this.schedule();
      }catch(error){this.report(error);}
    });
    const edit=(id,label,fn)=>this.$(id).addEventListener('click',()=>this.edit(label,fn));
    edit('timeline-locate','Locate',()=>RemoteLogic.locate(this.session,this.cursor));
    edit('timeline-set-in','Set range in',()=>this.setRange('in'));
    edit('timeline-set-out','Set range out',()=>this.setRange('out'));
    edit('timeline-move','Move clip',()=>this.movePiece(false,this.cursor));
    edit('timeline-copy','Copy clip',()=>this.movePiece(true,this.cursor));
    edit('timeline-split','Split clip',()=>this.splitPiece());
    edit('timeline-trim-in','Trim clip start',()=>this.trimPiece('in'));
    edit('timeline-trim-out','Trim clip end',()=>this.trimPiece('out'));
    edit('timeline-mute','Clip mute',()=>this.mutePiece());
    edit('timeline-gain-down','Clip gain',()=>this.adjustGain(-1));
    edit('timeline-gain-up','Clip gain',()=>this.adjustGain(1));
    this.$('timeline-gain-form').addEventListener('submit',event=>{
      event.preventDefault();
      const input=this.$('timeline-gain');
      if(input.value!==''&&input.checkValidity()){const gain=Number(input.value);this.edit('Clip gain',()=>this.setGain(gain));}
    });
    edit('timeline-fade-in','Fade in',()=>this.setFadeAtCursor('in'));
    edit('timeline-fade-out','Fade out',()=>this.setFadeAtCursor('out'));
    edit('timeline-clear-in','Clear fade in',()=>this.setFadeLength('in',0));
    edit('timeline-clear-out','Clear fade out',()=>this.setFadeLength('out',0));
    edit('timeline-undo','Undo',()=>this.session.undo());
    edit('timeline-redo','Redo',()=>this.session.redo());
    edit('timeline-crossfade','Crossfade',()=>this.crossfade());
    edit('timeline-clear-crossfade','Clear crossfade',()=>this.clearCrossfade());
    edit('timeline-apply-curve','Apply fade curve',()=>this.applyFadeCurve());
    this.$('timeline-crossfade-edge').addEventListener('change',()=>this.renderControls());
    this.$('timeline-destination').addEventListener('change',()=>{
      this.destinationId=this.$('timeline-destination').value;
      this.renderControls();
    });
    for(const [id,label,fn] of [
      ['timeline-cut','Cut clip',()=>this.copyOrCut(true)],
      ['timeline-clipboard-copy','Copy clip to clipboard',()=>this.copyOrCut(false)],
      ['timeline-paste','Paste clip',()=>this.pasteClip()],
      ['timeline-duplicate','Duplicate clip',()=>this.duplicatePiece()],
      ['timeline-delete','Delete clip',()=>this.deletePiece()],
      ['timeline-move-track','Move clip to track',()=>this.transferPiece(false)],
      ['timeline-copy-track','Copy clip to track',()=>this.transferPiece(true)],
      ['timeline-nudge-left','Nudge clip',()=>this.nudgePiece(-1)],
      ['timeline-nudge-right','Nudge clip',()=>this.nudgePiece(1)],
      ['timeline-slip-left','Slip clip',()=>this.slipPiece(-1)],
      ['timeline-slip-right','Slip clip',()=>this.slipPiece(1)],
      ['timeline-heal-prev','Heal clips',()=>this.healPair('before')],
      ['timeline-heal-next','Heal clips',()=>this.healPair('after')]
    ])edit(id,label,fn);
    this.$('timeline-rename-form').addEventListener('submit',event=>{
      event.preventDefault();
      const name=this.$('timeline-clip-name').value;
      this.edit('Rename clip',()=>this.renamePiece(name));
    });
    this.$('timeline-playlist-form').addEventListener('submit',event=>{
      event.preventDefault();
      const name=this.$('timeline-playlist-name').value;
      this.edit('Rename Playlist',()=>this.renameActivePlaylist(name));
    });
    // Safari can cancel a touch pointer when the page starts scrolling.
    // Use Touch Events for finger input, pointer events for mouse and pen.
    this.canvas.addEventListener('pointerdown',event=>{if(event.pointerType!=='touch')this.pointerDown(event);});
    this.canvas.addEventListener('pointermove',event=>{if(event.pointerType!=='touch')this.pointerMove(event);});
    this.canvas.addEventListener('pointerup',event=>{if(event.pointerType!=='touch')this.pointerUp(event);});
    this.canvas.addEventListener('pointercancel',event=>{if(event.pointerType!=='touch')this.cancelGesture();});
    this.canvas.addEventListener('lostpointercapture',event=>{if(event.pointerType!=='touch')this.cancelGesture();});
    this.canvas.addEventListener('touchstart',event=>this.touchStart(event),{passive:false});
    this.canvas.addEventListener('touchmove',event=>this.touchMove(event),{passive:false});
    this.canvas.addEventListener('touchend',event=>this.touchEnd(event),{passive:false});
    this.canvas.addEventListener('touchcancel',()=>this.cancelGesture(),{passive:true});
    this.resize=new ResizeObserver(()=>{
      if(!this.session)return;
      const size=this.$('timeline-stage').clientWidth<480?3:6;
      if(size!==this.bankSize){
        this.bank=Math.floor(this.bank*this.bankSize/size);
        this.bankSize=size;
        this.refreshLanes();
      }else this.schedule();
    });
    this.resize.observe(this.$('timeline-stage'));
  }

  report(error) {
    this.$('timeline-status').textContent=error?.message??String(error);
    this.options.report(error?.message??String(error),true);
  }

  map(){return this.session.musical.timeline;}
  playheadTick(){
    const t=this.session?.transport;
    return (t?.playing.value?t.location.value?.tick:t?.playStart.value)??t?.location.value?.tick??0;
  }

  activate(session,luna) {
    if(!session||!this.options.connected()||this.session===session)return;
    this.deactivate();
    this.session=session;
    this.quantize.bind(session,luna);
    this.bankSize=this.$('timeline-stage').clientWidth<480?3:6;
    if(this.sessionId!==session.uid){
      this.sessionId=session.uid;this.bank=0;this.selection=null;this.destinationId='';this.clipboard=null;
      this.cursor=this.playheadTick();this.start=Math.max(0,this.cursor-this.span()/4);
      this.$('timeline-search').value='';
    }
    this.scope=new Luna.Bindings();
    const scope=this.scope,t=session.transport;
    for(const p of [session.tracks,session.playlists])scope.on(p,()=>this.refreshLanes());
    for(const p of [session.markers,session.sources,session.context.waveformZoom,t.loopStart,t.loopStop,t.looping,t.playStart].filter(Boolean))scope.on(p,()=>this.schedule());
    scope.add(session.musical.timeline.onChange(()=>this.schedule()));
    scope.on(t.location,()=>this.placePlayhead());
    scope.on(t.playing,()=>{this.placePlayhead();this.renderControls();this.schedule();});
    for(const prop of [t.recordEnabled,t.countingIn,t.punchedIn])scope.on(prop,()=>this.schedule());
    scope.on(session.recordTakes,()=>this.watchTakes());
    this.watchTakes();
    this.refreshLanes();
    void session.sources?.load().then(()=>this.schedule(),()=>{});
  }

  deactivate(reset=false) {
    this.advanced.clear();
    this.quantize.clear();
    ++this.ticket;
    this.scope?.dispose();this.treeScope?.dispose();this.takeScope?.dispose();this.markerScope?.dispose();
    this.scope=this.treeScope=this.takeScope=this.markerScope=null;
    for(const watch of this.laneWatches.values())watch.dispose();
    this.laneWatches.clear();
    if(this.drawFrame)cancelAnimationFrame(this.drawFrame);
    this.drawFrame=0;this.loading=this.pending=false;
    this.session=null;this.scene=null;this.rows=[];this.selection=null;this.gesture=null;this.preview=null;
    this.ctx.setTransform(1,0,0,1,0,0);
    this.ctx.clearRect(0,0,this.canvas.width,this.canvas.height);
    this.$('timeline-playhead').hidden=true;
    this.$('timeline-bank-label').textContent='—';
    this.$('timeline-section').textContent='—';
    this.$('timeline-cursor').textContent='—';
    this.$('timeline-selection').textContent='Tap a clip to select it';
    this.$('timeline-status').textContent='';
    for(const id of ['timeline-prev','timeline-next','timeline-locate','timeline-set-in','timeline-set-out','timeline-move','timeline-copy','timeline-split','timeline-trim-in','timeline-trim-out','timeline-mute','timeline-undo','timeline-redo'])this.$(id).disabled=true;
    for(const id of ['timeline-gain','timeline-gain-down','timeline-gain-up','timeline-gain-apply','timeline-fade-in','timeline-fade-out','timeline-clear-in','timeline-clear-out'])this.$(id).disabled=true;
    this.$('timeline-gain').value='';
    this.$('timeline-fade-readout').textContent='Fade in — · Fade out —';
    this.$('timeline-touch-hint').textContent='Tap a clip to show drag handles.';
    this.gainSelectionKey=null;
    if(reset){this.sessionId='';this.clipboard=null;this.destinationId='';}
    this.$('timeline-clip-name').value='';this.$('timeline-clip-name').dataset.key='';
    this.$('timeline-playlist-name').value='';this.$('timeline-playlist-name').dataset.key='';
    for(const id of ['timeline-rename','timeline-playlist-rename','timeline-cut','timeline-clipboard-copy','timeline-paste','timeline-duplicate','timeline-delete','timeline-move-track','timeline-copy-track','timeline-nudge-left','timeline-nudge-right','timeline-slip-left','timeline-slip-right','timeline-heal-prev','timeline-heal-next','timeline-crossfade','timeline-clear-crossfade','timeline-apply-curve'])this.$(id).disabled=true;
  }

  tracks() {
    const search=this.$('timeline-search').value.trim().toLowerCase();
    return (this.session?.visibleTracks??[]).filter(track=>this.options.trackAllowed(track)&&this.session.playlistFor(track)&&String(track.name.value??'').toLowerCase().includes(search));
  }

  focusChanged() {
    if (!this.session) return;
    this.bank=0;
    this.selection=null;
    this.gesture=null;
    this.preview=null;
    this.refreshLanes();
  }

  changeBank(direction) {
    if(this.$(direction<0?'timeline-prev':'timeline-next').disabled||this.gesture)return;
    this.bank+=direction;
    this.selection=null;
    this.refreshLanes();
  }

  refreshLanes() {
    if(!this.session)return;
    this.treeScope?.dispose();
    const treeScope=this.treeScope=new Luna.Bindings(),session=this.session;
    for(const track of session.visibleTracks){
      for(const prop of [track.playlistUid,track.order,track.name])treeScope.on(prop,()=>this.refreshLanes());
      treeScope.on(track.color,()=>this.schedule());
    }
    const tracks=this.tracks();
    this.bank=Math.min(this.bank,Math.max(0,Math.ceil(tracks.length/this.bankSize)-1));
    const from=this.bank*this.bankSize;
    this.rows=tracks.slice(from,from+this.bankSize).map(track=>({track,lane:session.playlistFor(track)}));
    this.$('timeline-bank-label').textContent=tracks.length?from+1+'–'+(from+this.rows.length)+' of '+tracks.length:'No tracks';
    this.$('timeline-prev').disabled=this.bank===0;
    this.$('timeline-next').disabled=from+this.rows.length>=tracks.length;
    const lanes=new Set(this.rows.map(row=>row.lane));
    for(const [lane,watch] of this.laneWatches){if(!lanes.has(lane)){watch.dispose();this.laneWatches.delete(lane);}}
    for(const lane of lanes){
      if(this.laneWatches.has(lane))continue;
      const watch=new Luna.Bindings();
      this.laneWatches.set(lane,watch);
      const subscribe=()=>{
        if(this.session!==session||this.laneWatches.get(lane)!==watch)return;
        watch.clear();
        watch.on(lane.clips,subscribe);watch.on(lane.compiledClips,subscribe);watch.on(lane.name,()=>this.schedule());
        for(const clip of lane.clips.items){
          for(const p of [clip.name,clip.start,clip.stop,clip.sourceUid,clip.sourceStart,clip.sourceStop,clip.gain,clip.muted,clip.clipType,clip.renderState])watch.on(p,()=>this.schedule());
          if(clip.clipType.value==='midi'){
            watch.on(clip.midi.notes,()=>this.schedule());
            void clip.midi.ready().then(()=>this.schedule(),()=>{});
          }
        }
        for(const seg of lane.compiledClips.items)for(const p of [seg.start,seg.stop,seg.clipUid,seg.sourceStart,seg.sourceStop,seg.renderSourceUid,seg.renderSourceStart,seg.renderSourceStop,seg.needsRender,seg.fadeIn,seg.fadeOut])watch.on(p,()=>this.schedule());
        this.schedule();
      };
      watch.on(lane.clips,subscribe);watch.on(lane.compiledClips,subscribe);watch.on(lane.name,()=>this.schedule());
      void Promise.all([lane.clips.load(),lane.compiledClips.load()]).then(subscribe,error=>{if(this.session===session)this.report(error);});
    }
    this.watchMarkers();
    this.schedule();
  }

  watchMarkers() {
    if(!this.session)return;
    this.markerScope?.dispose();const group=this.markerScope=new Luna.Bindings();
    group.on(this.session.markers,()=>{this.watchMarkers();this.schedule();});
    for(const marker of this.session.markers.items)for(const p of [marker.location,marker.name,marker.color])group.on(p,()=>this.schedule());
  }

  watchTakes() {
    this.takeScope?.dispose();
    if(!this.session)return;
    const group=this.takeScope=new Luna.Bindings();
    for(const take of this.session.recordTakes.items){
      for(const p of [take.start,take.stop,take.sourceStop,take.sourceUid,take.notes].filter(Boolean))group.on(p,()=>this.schedule());
    }
    this.schedule();
  }

  span() {
    const zoom=this.$('timeline-zoom').value,bars=Number(zoom)||8;
    try{
      const map=this.map(),pos=map.barBeat(Math.max(0,this.start));
      if(zoom==='beat'){
        const a=map.tickAtBar(pos.bar),b=map.tickAtBar(pos.bar+1);
        const beats=map.gridTicks(a,b,'beat');
        return (beats[1]??b)-a;
      }
      return map.tickAtBar(pos.bar+bars)-map.tickAtBar(pos.bar);
    }catch{return zoom==='beat'?Luna.TICKS_PER_BEAT:bars*4*Luna.TICKS_PER_BEAT;}
  }

  page(direction) {
    this.$('timeline-follow').setAttribute('aria-pressed','false');
    this.start=Math.max(0,Math.round(this.start+direction*this.span()));
    this.schedule();
  }

  schedule() {
    if(!this.session||this.drawFrame)return;
    this.drawFrame=requestAnimationFrame(()=>{
      this.drawFrame=0;
      this.renderScene();
      this.requestWaves();
    });
  }

  // Draw the model first. Waveform requests populate the scene without holding
  // up scrolling, selections or edits. An old page can never paint a new view.
  renderScene() {
    if(!this.session)return;
    const width=Math.max(260,Math.round(this.$('timeline-stage').clientWidth));
    const height=this.rulerHeight+Math.max(1,this.rows?.length??0)*this.rowHeight;
    const labelWidth=width<480?76:118;
    const previous=this.scene;
    this.scene={width,height,labelWidth,start:this.start,span:this.span(),map:this.map(),rows:[],session:this.session};
    this.scene.end=this.scene.start+this.scene.span;
    const old=new Map((previous?.rows??[]).flatMap(row=>row.items.map(item=>[item.key,item])));
    for(const {track,lane} of this.rows??[]){
      const items=[];
      for(const seg of lane.compiledClips.inOrder()){
        const clip=lane.clips.byId(seg.clipUid.value??'');
        if(!clip||!Number.isFinite(seg.start.value)||!Number.isFinite(seg.stop.value))continue;
        const item={key:lane.id+':'+clip.id+':'+seg.start.value+':'+seg.stop.value,seg,clip,start:seg.start.value,stop:seg.stop.value,fadeIn:seg.fadeIn.value,fadeOut:seg.fadeOut.value};
        if(clip.clipType.value==='audio'&&this.session.sources){
          item.audio=Luna.compiledClipAudio(this.scene.map,seg,clip,this.session.sources);
          if(!item.audio&&seg.needsRender.value&&old.get(item.key)?.audio){item.audio=old.get(item.key).audio;item.held=true;}
        }
        items.push(item);
      }
      for(const take of this.session.recordTakes.forTrack(track)){
        if(!Number.isFinite(take.start.value)||!Number.isFinite(take.stop.value))continue;
        items.push({key:'take:'+take.id,seg:take,take,start:take.start.value,stop:take.stop.value,audio:take.audio});
      }
      for(const item of items){
        const before=old.get(item.key);
        if(before?.range&&item.audio&&before.audio&&before.audio.source.id===item.audio.source.id&&before.audio.startNs===item.audio.startNs&&(item.take||before.audio.stopNs===item.audio.stopNs)&&previous.start===this.scene.start&&previous.span===this.scene.span){
          item.range=before.range;
        }
      }
      this.scene.rows.push({track,lane,items});
    }
    this.paint();
    this.renderControls();
  }

  async requestWaves() {
    if(!this.scene||!this.session)return;
    if(this.loading){this.pending=true;return;}
    this.loading=true;const scene=this.scene,token=this.ticket;
    try{
      const kind=Luna.kindForScale(Math.max(1,(scene.map.seconds(scene.end)-scene.map.seconds(scene.start))*1e9/(scene.width-scene.labelWidth)));
      for(const row of scene.rows){
        const tasks=row.items.filter(item=>item.audio&&!item.held&&item.stop>scene.start&&item.start<scene.end&&(!item.range||item.take)).map(async item=>{
          const a=item.audio;
          const from=Math.max(a.startNs,Luna.audioNsAtTick(scene.map,item.seg,a,Math.max(item.start,scene.start))-Luna.OVERVIEW_PAIR_NS);
          const to=Math.min(a.stopNs,Luna.audioNsAtTick(scene.map,item.seg,a,Math.min(item.stop,scene.end))+Luna.OVERVIEW_PAIR_NS);
          if(to>from)item.range=await this.waves.range(a.source,from,to,kind);
        });
        await Promise.allSettled(tasks);
        if(this.ticket!==token)return;
        if(this.scene!==scene){
          // Capture can advance while a waveform page is being fetched. Retain
          // the completed bins in the current matching viewport until the next
          // request fills the remaining samples.
          const current=this.scene;
          if(current?.start===scene.start&&current?.span===scene.span){
            const latest=new Map(current.rows.flatMap(r=>r.items.map(i=>[i.key,i])));
            for(const item of row.items){
              const target=latest.get(item.key);
              if(item.range&&target?.audio&&target.audio.source.id===item.audio?.source.id&&target.audio.startNs===item.audio.startNs&&(!target.range||item.take))target.range=item.range;
            }
            this.paint();
          }
          return;
        }
        this.paint();
      }
    }catch(error){if(token===this.ticket)this.report(error);}
    finally{
      if(token===this.ticket){this.loading=false;if(this.pending){this.pending=false;void this.requestWaves();}}
    }
  }

  x(tick,scene=this.scene){return scene.labelWidth+(tick-scene.start)/scene.span*(scene.width-scene.labelWidth);}
  tick(x,scene=this.scene){return Math.round(Math.max(0,scene.start+(x-scene.labelWidth)/(scene.width-scene.labelWidth)*scene.span));}
  color(argb,alpha=1){
    if(!Number.isFinite(argb))return 'rgba(104,191,175,'+alpha+')';
    const rgb=[(argb>>>16)&255,(argb>>>8)&255,argb&255];
    // Dark track swatches need sufficient contrast for small waveform traces.
    const lift=rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722<85?.25:0;
    return 'rgba('+rgb.map(v=>Math.round(v+(255-v)*lift)).join(',')+','+alpha+')';
  }

  paint() {
    const scene=this.scene;if(!scene)return;
    const ctx=this.ctx,{width,height,labelWidth,rows,map,start,end}=scene;
    const ratio=Math.min(2,window.devicePixelRatio||1);
    if(this.canvas.width!==Math.round(width*ratio)||this.canvas.height!==Math.round(height*ratio)){
      this.canvas.width=Math.round(width*ratio);this.canvas.height=Math.round(height*ratio);
      this.canvas.style.width=width+'px';this.canvas.style.height=height+'px';
    }
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.fillStyle='#16191b';ctx.fillRect(0,0,width,height);
    ctx.font='11px Helvetica, Arial';ctx.textBaseline='middle';
    ctx.save();ctx.beginPath();ctx.rect(labelWidth,0,width-labelWidth,height);ctx.clip();
    ctx.fillStyle='#22272a';ctx.fillRect(labelWidth,0,width-labelWidth,this.rulerHeight);
    let lastLabel=-80;
    const barLines=map.gridTicks(Math.max(0,Math.floor(start)),Math.ceil(end),'bar');
    for(const tick of barLines){
      const x=this.x(tick);ctx.fillStyle='#40484d';ctx.fillRect(x,0,1,height);
      if(x-lastLabel>30){ctx.fillStyle='#dae2e8';ctx.fillText(String(map.barBeat(tick).bar),x+4,9);lastLabel=x;}
    }
    if((width-labelWidth)/(scene.span/Luna.TICKS_PER_BEAT)>16){
      for(const tick of map.gridTicks(Math.max(0,Math.floor(start)),Math.ceil(end),'beat')){ctx.fillStyle='#2c3235';ctx.fillRect(this.x(tick),15,1,height-15);}
    }
    const t=this.session.transport,from=t.loopStart.value,to=t.loopStop.value;
    if(Number.isFinite(from)&&Number.isFinite(to)&&to>from){
      ctx.fillStyle=t.looping.value?'#47784c55':'#64759b33';ctx.fillRect(this.x(from),15,this.x(to)-this.x(from),height-15);
      ctx.fillStyle='#829bb6';ctx.fillRect(this.x(from),16,2,20);ctx.fillRect(this.x(to),16,2,20);
    }
    for(const marker of this.session.markers.items){
      const tick=marker.location.value;if(!Number.isFinite(tick)||tick<start||tick>end)continue;
      const x=this.x(tick);ctx.fillStyle=this.color(marker.color.value);ctx.fillRect(x,17,1,height-17);ctx.fillText(marker.name.value??'Marker',x+3,28);
    }
    rows.forEach((row,index)=>{
      const y=this.rulerHeight+index*this.rowHeight;
      ctx.fillStyle='#303639';ctx.fillRect(labelWidth,y+this.rowHeight-1,width-labelWidth,1);
      for(const item of row.items)this.paintItem(item,row,y);
      for(const item of row.items)this.paintFades(item,y);
    });
    this.paintHandles();
    this.paintPreview();
    ctx.strokeStyle='#74a6cf';ctx.setLineDash([3,3]);ctx.beginPath();ctx.moveTo(this.x(this.cursor),0);ctx.lineTo(this.x(this.cursor),height);ctx.stroke();ctx.setLineDash([]);
    ctx.restore();
    ctx.fillStyle='#25292b';ctx.fillRect(0,0,labelWidth,height);
    ctx.fillStyle='#bbc5cc';ctx.fillText('TRACK',9,15);
    rows.forEach((row,index)=>{
      const y=this.rulerHeight+index*this.rowHeight;
      ctx.fillStyle=this.color(row.track.color.value);ctx.fillRect(0,y,4,this.rowHeight-1);
      ctx.fillStyle='#e8eef2';ctx.save();ctx.beginPath();ctx.rect(7,y,labelWidth-9,this.rowHeight);ctx.clip();
      ctx.fillText(row.track.name.value??row.track.id,9,y+18);ctx.restore();
      ctx.fillStyle='#87949d';ctx.fillText(row.track.trackType.value==='instrument'?'MIDI':row.track.stemFormat.value==='stereo'?'Stereo':'Audio',9,y+38);
      ctx.fillStyle='#111314';ctx.fillRect(0,y+this.rowHeight-1,labelWidth,1);
    });
    this.placePlayhead(false);
  }

  paintItem(item,row,y) {
    const scene=this.scene,ctx=this.ctx;
    if(item.stop<=scene.start||item.start>=scene.end)return;
    const a=this.x(item.start),b=this.x(item.stop),top=y+4,height=this.rowHeight-8;
    const x=Math.max(a,scene.labelWidth),right=Math.min(b,scene.width);
    const color=this.color(row.track.color.value),muted=item.clip?.muted.value===true;
    const selected=this.selection?.lane===row.lane&&this.selection.clipUid===item.clip?.id&&this.selection.start===item.start;
    ctx.fillStyle=item.take?'#662e30':selected?'#364d61':'#26363c';
    ctx.fillRect(a,top,Math.max(1,b-a),height);
    ctx.save();ctx.beginPath();ctx.rect(x,top,Math.max(1,right-x),height);ctx.clip();
    if(item.audio&&item.range?.count){
      const px0=Math.max(scene.labelWidth,Math.floor(a)),px1=Math.min(scene.width,Math.ceil(b));
      const gain=(this.session.context.waveformZoom.value??1)*10**((item.clip?.gain.value??0)/20);
      const cols=Luna.waveformColumns(item.range,Math.max(0,px1-px0),i=>Luna.audioNsAtTick(scene.map,item.seg,item.audio,this.tick(px0+i)),{gain});
      const lanes=Luna.waveformLanes(cols.channels.length,top+17,height-19,1);
      ctx.fillStyle=muted?this.color(row.track.color.value,.3):item.take?'#ff7772':color;
      ctx.beginPath();cols.channels.forEach((channel,i)=>Luna.traceWaveform(ctx,channel,lanes[i],px0));ctx.fill();
    }else if(item.clip?.clipType.value==='midi'||item.take?.isMidi){
      const notes=item.clip?.midi.notes.items??item.take?.notes.items??[];
      const base=item.clip?.start.value??item.start;
      if(notes.length){
        const pitches=notes.map(n=>n.pitch),low=Math.max(0,Math.min(...pitches)-1),high=Math.min(127,Math.max(...pitches)+1),step=(height-19)/(high-low+1);
        ctx.fillStyle=muted?this.color(row.track.color.value,.35):color;
        for(const note of notes){
          const n0=Math.max(item.start,base+note.startTick),n1=Math.min(item.stop,note.stopTick===undefined?item.stop:base+note.stopTick);
          if(n1>n0)ctx.fillRect(this.x(n0),top+17+(high-note.pitch)*step,Math.max(1,this.x(n1)-this.x(n0)),Math.max(1,Math.min(5,step*.8)));
        }
      }
    }
    ctx.fillStyle=item.take?'#ffd8d6':'#eaf0f4';
    const gainDb=item.clip?.gain.value;
    const gainLabel=Number.isFinite(gainDb)&&gainDb!==0?' · '+(gainDb>0?'+':'')+Number(gainDb.toFixed(1))+' dB':'';
    ctx.fillText(item.take?'Recording…':(item.clip?.name.value??item.clip?.id??'Clip')+(muted?' · muted':'')+gainLabel,x+4,top+8);
    ctx.restore();
    ctx.strokeStyle=selected?'#c2e3ff':color;ctx.lineWidth=selected?2:1;ctx.strokeRect(a+.5,top+.5,Math.max(1,b-a-1),height-1);ctx.lineWidth=1;
  }

  paintFades(item,y) {
    if(item.take||item.stop<=this.scene.start||item.start>=this.scene.end)return;
    const ctx=this.ctx,top=y+4,bottom=y+this.rowHeight-4;
    for(const [fade,isIn] of [[item.fadeIn,true],[item.fadeOut,false]]){
      if(!fade)continue;
      const a=this.x(fade.start),b=this.x(fade.stop),ya=isIn?bottom:top,yb=isIn?top:bottom;
      if(!fade.crossfade){ctx.fillStyle='#10141688';ctx.beginPath();ctx.moveTo(a,ya);ctx.lineTo(b,yb);ctx.lineTo(isIn?a:b,top);ctx.closePath();ctx.fill();}
      ctx.strokeStyle='#cbd6dc';ctx.beginPath();ctx.moveTo(a,ya);ctx.lineTo(b,yb);ctx.stroke();
    }
  }

  placePlayhead(follow=true) {
    if(!this.scene||!this.session)return;
    const tick=this.playheadTick(),el=this.$('timeline-playhead');
    const shown=tick>=this.scene.start&&tick<=this.scene.end;
    el.hidden=!shown;
    if(shown)el.style.transform='translateX('+this.x(tick)+'px)';
    if(follow&&!shown&&this.$('timeline-follow').getAttribute('aria-pressed')==='true'&&!this.gesture){
      this.start=Math.max(0,tick-this.span()/8);this.schedule();
    }
    // A readable performance cue follows the existing marker arrangement.
    const markers=this.session.markers.items.filter(m=>Number.isFinite(m.location.value)).sort((a,b)=>a.location.value-b.location.value);
    const current=markers.filter(m=>m.location.value<=tick).at(-1),next=markers.find(m=>m.location.value>tick);
    const text=(current?.name.value??'—')+(next?' → '+next.name.value:'');
    if(this.$('timeline-section').textContent!==text)this.$('timeline-section').textContent=text;
  }

  point(event){const r=this.canvas.getBoundingClientRect();return {x:event.clientX-r.left,y:event.clientY-r.top};}
  hit(p) {
    if(!this.scene||p.x<this.scene.labelWidth||p.y<this.rulerHeight)return undefined;
    const index=Math.floor((p.y-this.rulerHeight)/this.rowHeight),row=this.rows[index];
    if(!row)return;
    const tick=this.tick(p.x);
    const seg=row.lane.compiledClips.inOrder().find(seg=>seg.start.value<=tick&&tick<seg.stop.value);
    const clip=seg&&row.lane.clips.byId(seg.clipUid.value??'');
    return seg&&clip?{row,index,seg,clip}:undefined;
  }

  snap(tick) {
    const mode=this.$('timeline-snap').value;
    if(mode==='off')return Math.round(Math.max(0,tick));
    const map=this.map();
    const bar=map.barBeat(Math.max(0,Math.round(tick))).bar;
    const lines=map.gridTicks(map.tickAtBar(Math.max(1,bar-1)),map.tickAtBar(bar+2),mode,this.$('timeline-modifier').value);
    return lines.reduce((best,line)=>Math.abs(line-tick)<Math.abs(best-tick)?line:best,lines[0]??tick);
  }

  select(hit) {
    if(!hit)return;
    if(this.selection?.lane!==hit.row.lane||this.selection.clipUid!==hit.clip.id)this.destinationId=hit.row.track.id;
    this.selection={lane:hit.row.lane,clipUid:hit.clip.id,start:hit.seg.start.value};
  }

  selected() {
    const selection=this.selection;
    if(!selection||!this.rows?.some(row=>row.lane===selection.lane))return undefined;
    const row=this.rows.find(row=>row.lane===selection.lane);
    const clip=selection.lane.clips.byId(selection.clipUid);
    const seg=selection.lane.compiledClips.ofClip(selection.clipUid).find(piece=>piece.start.value===selection.start);
    if(!seg||!clip)return undefined;
    return {lane:selection.lane,track:row.track,seg,clip,whole:seg.start.value===clip.start.value&&seg.stop.value===clip.stop.value};
  }

  handleLayout(item=this.selected()) {
    if(!item||!this.scene||(!this.options.idle()&&!this.editing)||item.track.frozen.value===true)return [];
    const index=this.rows.findIndex(row=>row.lane===item.lane);
    if(index<0)return [];
    const start=item.seg.start.value,stop=item.seg.stop.value;
    const top=this.rulerHeight+index*this.rowHeight+4,bottom=top+this.rowHeight-8;
    const min=this.scene.labelWidth+10,max=this.scene.width-10;
    const handles=[];
    const add=(kind,tick,y)=>{
      const edgeX=this.x(tick);
      if(edgeX<this.scene.labelWidth-1||edgeX>this.scene.width+1)return;
      handles.push({kind,tick,edgeX,x:Math.max(min,Math.min(max,edgeX)),y});
    };
    const visibleStart=Math.max(start,this.scene.start),visibleStop=Math.min(stop,this.scene.end);
    if(visibleStart<visibleStop)add('move',Math.round((visibleStart+visibleStop)/2),(top+bottom)/2);
    if(item.whole){
      add('trim-in',start,bottom-12);
      add('trim-out',stop,bottom-12);
    }
    for(const edge of ['in','out']){
      if(!this.fadeAllowed(item,edge))continue;
      const fade=this.plainFade(item,edge);
      add('fade-'+edge,fade?(edge==='in'?fade.stop:fade.start):(edge==='in'?start:stop),top+12);
    }
    // Keep the handles visible and individually hittable on short clips,
    // including clips that occupy only a few pixels at the current zoom.
    for(const kind of ['trim','fade']){
      const pair=handles.filter(h=>h.kind.startsWith(kind));
      if(pair.length===2&&pair[1].x-pair[0].x<32){
        const middle=Math.max(min+16,Math.min(max-16,(pair[0].x+pair[1].x)/2));
        pair[0].x=middle-16;pair[1].x=middle+16;
      }
    }
    return handles;
  }

  paintHandles() {
    const ctx=this.ctx;
    for(const h of this.handleLayout()){
      const fade=h.kind.startsWith('fade');
      ctx.save();
      ctx.fillStyle=fade?'#f7bc52':h.kind==='move'?'#97c8f1':'#e8f3fa';
      ctx.strokeStyle=ctx.fillStyle;
      ctx.lineWidth=1.5;
      if(Math.abs(h.edgeX-h.x)>2){
        ctx.beginPath();ctx.moveTo(h.edgeX,h.y);ctx.lineTo(h.x,h.y);ctx.stroke();
      }
      ctx.strokeStyle='#141719';
      if(fade){
        ctx.beginPath();ctx.moveTo(h.x,h.y-9);ctx.lineTo(h.x+9,h.y);ctx.lineTo(h.x,h.y+9);ctx.lineTo(h.x-9,h.y);ctx.closePath();ctx.fill();ctx.stroke();
      }else if(h.kind==='move'){
        ctx.fillRect(h.x-10,h.y-6,20,12);ctx.strokeRect(h.x-10,h.y-6,20,12);
        ctx.fillStyle='#34495b';
        for(const offset of [-5,0,5])ctx.fillRect(h.x+offset-1,h.y-1,2,2);
      }else{
        ctx.fillRect(h.x-7,h.y-10,14,20);ctx.strokeRect(h.x-7,h.y-10,14,20);
        ctx.strokeStyle='#44525b';ctx.beginPath();ctx.moveTo(h.x-2,h.y-6);ctx.lineTo(h.x-2,h.y+6);ctx.moveTo(h.x+2,h.y-6);ctx.lineTo(h.x+2,h.y+6);ctx.stroke();
      }
      ctx.restore();
    }
  }

  paintPreview() {
    const p=this.preview;if(!p)return;
    const ctx=this.ctx,y=this.rulerHeight+p.row*this.rowHeight+4,bottom=y+this.rowHeight-8;
    ctx.save();
    if(p.kind?.startsWith('fade')){
      const isIn=p.kind==='fade-in',a=this.x(isIn?p.start:p.stop-p.length),b=this.x(isIn?p.start+p.length:p.stop);
      ctx.fillStyle='#f7bc5245';ctx.strokeStyle='#f7bc52';ctx.lineWidth=2;
      ctx.beginPath();ctx.moveTo(a,isIn?bottom:y);ctx.lineTo(b,isIn?y:bottom);ctx.lineTo(isIn?a:b,y);ctx.closePath();ctx.fill();
      ctx.beginPath();ctx.moveTo(a,isIn?bottom:y);ctx.lineTo(b,isIn?y:bottom);ctx.stroke();
      const ms=Math.round((this.map().seconds(isIn?p.start+p.length:p.stop)-this.map().seconds(isIn?p.start:p.stop-p.length))*1000);
      ctx.fillStyle='#ffdf9a';ctx.fillText(ms+' ms',Math.max(this.scene.labelWidth+4,Math.min(this.scene.width-62,a+5)),y+19);
    }else{
      const a=this.x(p.start),b=this.x(p.stop);
      ctx.fillStyle='#8cb4cf55';ctx.fillRect(a,y,b-a,bottom-y);
      ctx.strokeStyle='#c5e4ff';ctx.strokeRect(a,y,b-a,bottom-y);
    }
    ctx.restore();
  }

  hitHandle(point) {
    return this.handleLayout().filter(h=>Math.abs(h.x-point.x)<=17&&Math.abs(h.y-point.y)<=17)
      .sort((a,b)=>Math.hypot(a.x-point.x,a.y-point.y)-Math.hypot(b.x-point.x,b.y-point.y))[0];
  }

  touchPoint(touch) {
    return {pointerId:'touch:'+touch.identifier,button:0,clientX:touch.clientX,clientY:touch.clientY};
  }

  touchStart(event) {
    if(event.touches.length!==1){this.cancelGesture();return;}
    const touch=event.touches[0];
    this.pointerDown(this.touchPoint(touch),false);
    const g=this.gesture;
    if(!g||g.id!=='touch:'+touch.identifier)return;
    // Claim direct clip edits before Safari can turn the gesture into a page
    // scroll. Empty timeline space still scrolls normally; vertical drags
    // starting on an editable clip are forwarded to the page, never an edit.
    g.touchLocked=!!(g.handle||(g.mode==='move'&&g.hit&&this.options.idle()&&g.hit.row.track.frozen.value!==true));
    g.lastClientY=touch.clientY;
    g.initialClientY=touch.clientY;
    if(g.touchLocked&&event.cancelable)event.preventDefault();
  }

  touchMove(event) {
    const g=this.gesture;
    if(!g||typeof g.id!=='string')return;
    if(event.touches.length!==1){this.cancelGesture();return;}
    const touch=Array.from(event.touches).find(t=>'touch:'+t.identifier===g.id);
    if(!touch)return;
    const point=this.point(touch),dx=point.x-g.point.x,dy=touch.clientY-g.initialClientY;
    if(!g.dragging&&Math.abs(dy)>8&&Math.abs(dy)>Math.abs(dx)*1.25){
      if(!g.touchLocked){this.cancelGesture();return;}
      g.scrolling=true;
    }
    if(g.scrolling){
      if(event.cancelable)event.preventDefault();
      window.scrollBy(0,g.lastClientY-touch.clientY);
      g.lastClientY=touch.clientY;
      return;
    }
    if(g.touchLocked||g.dragging||Math.abs(dx)>5&&Math.abs(dx)>Math.abs(dy)*1.25){
      if(event.cancelable)event.preventDefault();
      else if(!g.touchLocked){this.cancelGesture();return;}
      this.pointerMove(this.touchPoint(touch));
    }
    g.lastClientY=touch.clientY;
  }

  touchEnd(event) {
    const g=this.gesture;
    if(!g||typeof g.id!=='string')return;
    const touch=Array.from(event.changedTouches).find(t=>'touch:'+t.identifier===g.id);
    if(!touch)return;
    if(event.cancelable)event.preventDefault();
    if(g.scrolling){this.cancelGesture();return;}
    if(g.dragging)this.pointerMove(this.touchPoint(touch));
    this.pointerUp(this.touchPoint(touch));
  }

  pointerDown(event,capture=true) {
    if(!this.scene||!this.session||event.button!==0||this.gesture||this.editing)return;
    const point=this.point(event);
    if(point.x<this.scene.labelWidth)return;
    const mode=this.$('timeline-mode').value;
    const handle=this.options.idle()?this.hitHandle(point):undefined;
    const selected=handle&&this.selected();
    const index=selected?this.rows.findIndex(row=>row.lane===selected.lane):-1;
    const hit=selected?{row:this.rows[index],index,seg:selected.seg,clip:selected.clip}:this.hit(point);
    this.gesture={id:event.pointerId,point,hit,start:this.start,mode,handle,
      tickPerPixel:this.scene.span/(this.scene.width-this.scene.labelWidth),
      clipStart:hit?.seg.start.value,clipStop:hit?.seg.stop.value};
    if(capture){try{this.canvas.setPointerCapture(event.pointerId);}catch{}}
  }

  pointerMove(event) {
    const g=this.gesture;if(!g||g.id!==event.pointerId)return;
    const p=this.point(event),dx=p.x-g.point.x,dy=p.y-g.point.y;
    const threshold=g.handle?3:6;
    if(!g.dragging&&Math.abs(dx)>threshold&&Math.abs(dx)>Math.abs(dy)*1.25)g.dragging=true;
    if(!g.dragging)return;
    if((g.handle||g.mode==='move')&&g.hit&&g.hit.row.track.frozen.value!==true&&this.options.idle()){
      const delta=Math.round(dx*g.tickPerPixel),kind=g.handle?.kind??'move';
      const from=g.clipStart,to=g.clipStop,min=Luna.TICKS_PER_DISPLAY_TICK;
      let start=from,stop=to,length;
      if(kind==='move'){
        start=this.snap(Math.max(0,from+delta));stop=start+to-from;
      }else if(kind==='trim-in'){
        start=Math.min(to-min,this.snap(Math.max(0,from+delta)));
        if(g.hit.clip.clipType.value!=='audio')start=Math.max(from,start);
      }else if(kind==='trim-out'){
        stop=Math.max(from+min,this.snap(Math.max(0,to+delta)));
        if(g.hit.clip.clipType.value!=='audio')stop=Math.min(to,stop);
      }else{
        const edge=kind==='fade-in'?'in':'out';
        const current=this.plainFade({seg:g.hit.seg},edge);
        const base=current?(edge==='in'?current.stop:current.start):g.handle.tick;
        const target=base+delta;
        length=Math.max(0,Math.min(to-from,edge==='in'?target-from:to-target));
        if(length<min)length=0;
      }
      this.select(g.hit);
      this.$('timeline-follow').setAttribute('aria-pressed','false');
      this.preview={kind,row:g.hit.index,start,stop,length};
      this.paint();
    }else{
      this.$('timeline-follow').setAttribute('aria-pressed','false');
      this.start=Math.max(0,Math.round(g.start-dx*g.tickPerPixel));this.schedule();
    }
  }

  pointerUp(event) {
    const g=this.gesture;if(!g||g.id!==event.pointerId)return;
    this.gesture=null;
    if(g.dragging){
      const preview=this.preview;
      const item=this.selected();
      if(!preview)return;
      if(!this.options.idle()||!item||item.clip.id!==g.hit.clip.id||item.lane.id!==g.hit.row.lane.id||item.seg.start.value!==g.clipStart||item.seg.stop.value!==g.clipStop){this.cancelGesture();return;}
      const {kind,start,stop,length}=preview;
      if(kind==='move'&&start!==g.clipStart)this.edit('Move clip',()=>this.movePiece(false,start));
      else if(kind==='trim-in'&&start!==g.clipStart)this.edit('Trim clip start',()=>this.trimBounds(start,stop));
      else if(kind==='trim-out'&&stop!==g.clipStop)this.edit('Trim clip end',()=>this.trimBounds(start,stop));
      else if(kind==='fade-in'||kind==='fade-out'){
        const edge=kind==='fade-in'?'in':'out';
        this.edit(edge==='in'?'Fade in':'Fade out',()=>this.setFadeLength(edge,length));
      }else{
        this.$('timeline-status').textContent='The drag snapped to its original position. Choose Free or a finer grid.';
        this.cancelGesture();
      }
      return;
    }
    const p=this.point(event);
    this.cursor=this.snap(this.tick(p.x));
    this.$('timeline-follow').setAttribute('aria-pressed','false');
    if(g.hit)this.select(g.hit);
    if(p.y<this.rulerHeight&&this.options.idle())this.edit('Locate',()=>RemoteLogic.locate(this.session,this.cursor));
    this.schedule();
  }

  cancelGesture() {
    this.gesture=null;
    if(!this.editing){this.preview=null;this.paint();}
  }

  edit(label,fn) {
    if(!this.session||!this.options.idle()||this.editing)return;
    const session=this.session;
    this.editing=true;
    this.options.action(async(s,valid)=>{
      try{
        if(this.session!==session)throw Error('The session changed.');
        await fn(valid);
        this.$('timeline-status').textContent=label+' complete';
      }catch(error){this.report(error);throw error;}
      finally{
        this.editing=false;
        if(this.session===session){this.renderScene();this.preview=null;this.paint();this.schedule();}
      }
    },label);
  }

  async movePiece(copy,destination) {
    const item=this.selected();if(!item||item.track.frozen.value===true)throw Error('Select an editable visible clip first.');
    const result=await item.seg.move(destination,{copy});
    this.selection={lane:item.lane,clipUid:result.clipUid.value,start:result.start.value};
    this.cursor=result.start.value??destination;
  }

  async splitPiece() {
    const item=this.selected();
    if(!item||this.cursor<=item.seg.start.value||this.cursor>=item.seg.stop.value)throw Error('Place the cursor inside the selected piece.');
    const pieces=await item.clip.split(this.cursor);
    const clip=pieces.find(clip=>clip.start.value===this.cursor)??pieces[0];
    if(clip)this.selection={lane:item.lane,clipUid:clip.id,start:clip.start.value};
  }

  async trimPiece(edge) {
    const item=this.selected();
    if(!item?.whole)throw Error('Trim a fully visible clip; split an overlapping piece first.');
    const start=edge==='in'?this.cursor:item.clip.start.value,stop=edge==='out'?this.cursor:item.clip.stop.value;
    if(start>=stop||start<item.clip.start.value||stop>item.clip.stop.value)throw Error('Place the cursor inside the clip to trim.');
    await this.trimBounds(start,stop);
  }

  async trimBounds(start,stop) {
    const item=this.selected();
    if(!item?.whole||item.track.frozen.value===true||start<0||start>=stop)throw Error('Select a fully visible, editable clip.');
    const growing=start<item.clip.start.value||stop>item.clip.stop.value;
    if(growing){
      if(item.clip.clipType.value!=='audio')throw Error('This clip can only be shortened.');
      const source=this.session.sources?.byId(item.clip.sourceUid.value);
      if(!source)throw Error('The source audio is not available for extending this clip.');
      if(!Number.isFinite(source.length.value))await source.load();
      const {sourceStartNs,sourceStopNs}=await item.clip.sourceRangeAt(start,stop);
      if(!Number.isFinite(source.length.value)||sourceStartNs<0||sourceStopNs>source.length.value+1)throw Error('The requested trim extends beyond the source audio.');
    }
    await item.clip.trim(start,stop);
    this.selection={lane:item.lane,clipUid:item.clip.id,start};
  }

  gainAllowed(item) {
    // The native gain command changes what plays over an edit range.
    // Isolate the clip to avoid also splitting or changing a hidden clip.
    return this.isolatedPiece(item)&&item.clip.clipType.value==='audio'&&Number.isFinite(item.clip.gain.value);
  }

  async adjustGain(delta) {
    const item=this.selected();
    if(!this.gainAllowed(item))throw Error('Select a fully visible audio clip without overlaps.');
    await this.setGain(item.clip.gain.value+delta);
  }

  async setGain(value) {
    const item=this.selected();
    if(!this.gainAllowed(item)||item.track.frozen.value===true)throw Error('Select a fully visible audio clip without overlaps.');
    if(!Number.isFinite(value))throw Error('Enter a clip gain in dB.');
    const gain=Math.max(-144,Math.min(48,Math.round(value*10)/10));
    if(Math.abs(gain-item.clip.gain.value)>0.001)await item.clip.gain.set(gain);
  }

  plainFade(item,edge) {
    const fade=(edge==='in'?item?.seg.fadeIn:item?.seg.fadeOut)?.value;
    return fade&&!fade.crossfade?fade:undefined;
  }

  fadeAllowed(item,edge) {
    if(!item||item.clip.clipType.value!=='audio'||item.seg.reportsFades.value!==true)return false;
    if(edge==='in')return item.seg.start.value===item.clip.start.value&&!item.seg.fadeIn.value?.crossfade;
    return item.seg.stop.value===item.clip.stop.value&&!item.seg.fadeOut.value?.crossfade;
  }

  async setFadeAtCursor(edge) {
    const item=this.selected();
    if(!this.fadeAllowed(item,edge))throw Error('Select an audio clip edge without a crossfade.');
    const start=item.seg.start.value,stop=item.seg.stop.value;
    if(this.cursor<=start||this.cursor>=stop)throw Error('Place the edit cursor inside the selected clip.');
    await this.setFadeLength(edge,edge==='in'?this.cursor-start:stop-this.cursor);
  }

  async setFadeLength(edge,length) {
    const item=this.selected();
    if(!this.fadeAllowed(item,edge)||item.track.frozen.value===true)throw Error('Select an editable audio edge without a crossfade.');
    const span=item.seg.stop.value-item.seg.start.value;
    const ticks=Math.round(length);
    if(!Number.isFinite(ticks)||ticks<0||ticks>span)throw Error('Invalid fade length.');
    const existing=this.plainFade(item,edge);
    if(ticks===0&&!existing)return;
    if(existing&&existing.stop-existing.start===ticks)return;
    if(edge==='in'){
      if(ticks)await item.clip.setFadeIn(ticks,existing?{}:{shape:this.$('timeline-fade-shape').value});else await item.clip.removeFadeIn();
    }else{
      if(ticks)await item.clip.setFadeOut(ticks,existing?{}:{shape:this.$('timeline-fade-shape').value});else await item.clip.removeFadeOut();
    }
    // Fade commands can resolve before their compiled representation changes.
    // Verify the actual audible fade and preserve the preview through the wait.
    const edgeTick=edge==='in'?item.clip.start.value:item.clip.stop.value;
    await Luna.settle(()=>{
      const piece=item.lane.compiledClips.ofClip(item.clip.id).find(seg=>(edge==='in'?seg.start.value:seg.stop.value)===edgeTick);
      if(!piece)return false;
      const fade=this.plainFade({seg:piece},edge);
      return ticks===0?!fade:!!fade&&Math.abs(fade.stop-fade.start-ticks)<=Luna.TICKS_PER_DISPLAY_TICK;
    },'clip fade edit',{refresh:()=>item.lane.compiledClips.reload()});
  }

  editablePiece(item=this.selected()) {
    return !!item&&item.track.frozen.value!==true&&item.track.enabled.value!==false;
  }

  isolatedPiece(item) {
    return !!item?.whole&&!item.lane.clips.items.some(clip=>clip.id!==item.clip.id&&clip.start.value<item.clip.stop.value&&clip.stop.value>item.clip.start.value);
  }

  trackFormat(track) {
    if(!track)return '';
    return track.trackType.value==='audio'?'audio:'+track.stemFormat.value:track.trackType.value==='instrument'?'midi':'';
  }

  availableTracks() {
    return (this.session?.visibleTracks??[]).filter(track=>this.trackFormat(track)&&track.frozen.value!==true&&track.enabled.value!==false&&this.session.playlistFor(track));
  }

  destination() {
    return this.availableTracks().find(track=>track.id===this.destinationId);
  }

  async renamePiece(name) {
    const item=this.selected(),label=String(name??'').trim();
    if(!this.editablePiece(item)||!label)throw Error('Select an editable clip and enter its name.');
    if(item.clip.name.value!==label)await item.clip.name.set(label);
    await Luna.settle(()=>item.clip.name.value===label,'rename clip',{refresh:()=>item.clip.reload({children:false,commands:false,flatvalue:true})});
  }

  async renameActivePlaylist(name) {
    const item=this.selected();
    const lane=item?.lane??(this.destination()&&this.session.playlistFor(this.destination()));
    if(!lane)throw Error('Choose a track and playlist.');
    await RemoteLogic.renamePlaylist(this.session,lane.id,name);
  }

  async deletePiece() {
    const item=this.selected();
    if(!this.editablePiece(item)||!item.whole)throw Error('Select a fully visible clip to delete.');
    await item.clip.delete();
    this.selection=null;
  }

  // Selection edits use LUNA's native clipboard. Restore the desktop
  // selection after each operation, including interrupted or failed edits.
  async withTimelineSelection(track,start,stop,fn) {
    const session=this.session,context=session.context;
    await context.refreshSelection().catch(()=>{});
    const saved=context.snapshot();
    try{
      await session.selectTimeline({tracks:[track],startTick:start,stopTick:stop});
      return await fn(context);
    }finally{
      await context.restore(saved).catch(()=>{});
    }
  }

  async copyOrCut(cut) {
    const item=this.selected();
    if(!this.editablePiece(item)||!this.isolatedPiece(item))throw Error('Choose an isolated, fully visible clip for native cut or copy.');
    const start=item.seg.start.value,stop=item.seg.stop.value;
    const clipboard={sessionId:this.session.uid,format:this.trackFormat(item.track),duration:stop-start,name:item.clip.name.value??'Clip'};
    await this.withTimelineSelection(item.track,start,stop,context=>cut?context.cut():context.copy());
    if(cut){
      await Luna.settle(()=>!item.lane.clips.byId(item.clip.id),'cut clip',{refresh:()=>item.lane.clips.reload()});
      this.selection=null;
    }
    this.clipboard=clipboard;
    this.destinationId=item.track.id;
  }

  async loadLane(lane) {
    await Promise.all([lane.clips.load(),lane.compiledClips.load()]);
    await lane.clips.membersReady();
  }

  async landedClip(lane,before,start,duration) {
    const find=()=>lane.clips.items.find(clip=>clip.start.value===start&&clip.stop.value===start+duration&&!before.has(clip.id));
    await Luna.settle(()=>!!find(),'destination clip',{refresh:async()=>{
      await lane.clips.reload();await lane.clips.membersReady();await lane.compiledClips.reload();
    }});
    const clip=find();
    await lane.compiledClips.reload();
    const pieces=lane.compiledClips.ofClip(clip.id);
    return pieces.find(seg=>seg.start.value===start)??pieces[0];
  }

  revealPiece(track,lane,seg) {
    const session=this.session;
    this.destinationId=track.id;
    this.selection=seg?{lane,clipUid:seg.clipUid.value,start:seg.start.value}:null;
    if(seg)this.cursor=seg.start.value;
    if(!this.tracks().some(t=>t.id===track.id))this.$('timeline-search').value='';
    const index=this.tracks().findIndex(t=>t.id===track.id);
    if(index>=0)this.bank=Math.floor(index/this.bankSize);
    if(!this.scene||this.cursor<this.scene.start||this.cursor>=this.scene.end)this.start=Math.max(0,this.cursor-this.span()/4);
    this.$('timeline-follow').setAttribute('aria-pressed','false');
    if(this.session===session)this.refreshLanes();
  }

  async pasteClip() {
    const target=this.destination(),clipboard=this.clipboard;
    if(!target||!clipboard||clipboard.sessionId!==this.session.uid||clipboard.format!==this.trackFormat(target))throw Error('Copy or cut a compatible clip first, then choose a destination track.');
    const lane=this.session.playlistFor(target),at=this.cursor;
    await this.loadLane(lane);
    const before=new Set(lane.clips.items.map(clip=>clip.id));
    await this.withTimelineSelection(target,at,at,context=>context.paste());
    const seg=await this.landedClip(lane,before,at,clipboard.duration);
    this.revealPiece(target,lane,seg);
  }

  async duplicatePiece() {
    const item=this.selected();if(!this.editablePiece(item))throw Error('Select an editable clip.');
    await this.movePiece(true,item.seg.stop.value);
  }

  async transferPiece(copy) {
    const item=this.selected(),target=this.destination();
    if(!this.editablePiece(item)||!target||target===item.track||this.trackFormat(target)!==this.trackFormat(item.track))throw Error('Choose another compatible track.');
    const lane=this.session.playlistFor(target),start=item.seg.start.value,stop=item.seg.stop.value,at=this.cursor;
    await this.loadLane(lane);
    const before=new Set(lane.clips.items.map(clip=>clip.id));
    const session=this.session,ctx=session.context;
    await ctx.refreshSelection().catch(()=>{});
    const saved=ctx.snapshot();
    try{
      await session.moveClips(at,{startTick:start,stopTick:stop,playlists:[{from:item.lane,to:lane}],copy,moveAutomation:false});
    }finally{await ctx.restore(saved).catch(()=>{});}
    const seg=await this.landedClip(lane,before,at,stop-start);
    if(!copy)await Luna.settle(()=>!item.lane.compiledClips.ofClip(item.clip.id).some(piece=>piece.start.value===start&&piece.stop.value===stop),'source clip moved',{refresh:()=>item.lane.compiledClips.reload()});
    this.revealPiece(target,lane,seg);
  }

  async nudgePiece(direction) {
    const item=this.selected();
    if(!this.editablePiece(item))throw Error('Select an editable clip.');
    const mode=this.$('timeline-nudge-step').value,start=item.seg.start.value;
    const custom=Number(this.$('timeline-custom-step').value);
    if(mode==='tick'&&(!Number.isInteger(custom)||custom<1||custom>9600))throw Error('Choose 1–9600 display ticks.');
    let step=custom*Luna.TICKS_PER_DISPLAY_TICK;
    if(mode!=='tick'){
      const map=this.map(),bar=map.barBeat(start).bar;
      const points=map.gridTicks(map.tickAtBar(Math.max(1,bar-1)),map.tickAtBar(bar+2),mode,this.$('timeline-modifier').value);
      const index=Math.max(0,points.findIndex(p=>p>start)-1);
      step=points[index+1]-points[index];
    }
    const at=Math.max(this.session.transport.arrangementStart.value??0,start+direction*step);
    if(Number.isSafeInteger(at)&&at!==start)await this.movePiece(false,at);
  }

  async slipPiece(direction) {
    const item=this.selected(),ms=Number(this.$('timeline-slip-ms').value);
    if(!this.editablePiece(item)||!this.isolatedPiece(item)||item.clip.clipType.value!=='audio')throw Error('Select an isolated audio clip.');
    if(!Number.isFinite(ms)||ms<=0)throw Error('Enter a positive slip step in milliseconds.');
    const source=this.session.sources?.byId(item.clip.sourceUid.value);
    if(!source)throw Error('The source audio is unavailable.');
    if(!Number.isFinite(source.length.value))await source.load();
    const shift=direction*ms*1e6;
    if(item.clip.sourceStart.value-shift<0||item.clip.sourceStop.value-shift>source.length.value+1)throw Error('The slip would move beyond the source audio.');
    await item.clip.slip(shift);
  }

  adjacent(item,edge) {
    if(!item)return;
    const segments=item.lane.compiledClips.inOrder();
    const left=edge==='after'?item.seg:segments.find(seg=>seg.stop.value===item.seg.start.value);
    const right=edge==='before'?item.seg:segments.find(seg=>seg.start.value===item.seg.stop.value);
    if(!left||!right||left.clipUid.value===right.clipUid.value||left.stop.value!==right.start.value)return;
    const leftClip=item.lane.clips.byId(left.clipUid.value),rightClip=item.lane.clips.byId(right.clipUid.value);
    if(!leftClip||!rightClip)return;
    return {lane:item.lane,left,right,leftClip,rightClip,edit:left.stop.value};
  }

  crossfadePair(item=this.selected()) {
    const pair=this.adjacent(item,this.$('timeline-crossfade-edge').value);
    return pair&&pair.leftClip.clipType.value==='audio'&&pair.rightClip.clipType.value==='audio'&&pair.left.reportsFades.value===true&&pair.right.reportsFades.value===true?pair:undefined;
  }

  async sourceCovers(clip,start,stop) {
    const source=this.session.sources?.byId(clip.sourceUid.value);
    if(!source)return false;
    if(!Number.isFinite(source.length.value))await source.load();
    const range=await clip.sourceRangeAt(start,stop);
    return Number.isFinite(source.length.value)&&range.sourceStartNs>=0&&range.sourceStopNs<=source.length.value+1;
  }

  async crossfade() {
    const item=this.selected(),pair=this.crossfadePair(item);
    const ms=Number(this.$('timeline-crossfade-ms').value),align=this.$('timeline-crossfade-align').value;
    if(!this.editablePiece(item)||!pair)throw Error('Choose adjoining audio pieces.');
    if(!Number.isFinite(ms)||ms<=0)throw Error('Enter a positive crossfade length.');
    const map=this.map(),time=map.seconds(pair.edit);
    const before=align==='before'?ms:align==='center'?ms/2:0,after=ms-before;
    const start=Math.round(map.tickAtSeconds(time-before/1000)),stop=Math.round(map.tickAtSeconds(time+after/1000));
    if(start<pair.left.start.value||stop>pair.right.stop.value||start>=stop)throw Error('The crossfade exceeds the adjacent pieces.');
    const length=stop-start,pre=align==='before'?length:align==='after'?0:Math.floor(length/2);
    const actualStart=pair.edit-pre,actualStop=actualStart+length;
    if(actualStart<pair.left.start.value||actualStop>pair.right.stop.value)throw Error('The crossfade exceeds the adjacent pieces.');
    if(!(await this.sourceCovers(pair.leftClip,actualStart,actualStop))||!(await this.sourceCovers(pair.rightClip,actualStart,actualStop)))throw Error('There is insufficient source audio to crossfade at this edit. Try a shorter fade or another alignment.');
    const existing=pair.left.fadeOut.value?.crossfade;
    await pair.left.crossfade(pair.right,length,{align,...(existing?{}:{shape:this.$('timeline-fade-shape').value})});
    await Luna.settle(()=>pair.left.fadeOut.value?.crossfade===true&&pair.right.fadeIn.value?.crossfade===true,'crossfade halves',{refresh:()=>pair.lane.compiledClips.reload()});
  }

  async clearCrossfade() {
    const item=this.selected(),pair=this.crossfadePair(item);
    if(!this.editablePiece(item)||!pair)throw Error('Choose a crossfade between adjoining clips.');
    await pair.left.removeCrossfade(pair.right);
  }

  selectedFades(item) {
    if(!item)return [];
    const set=new Map(),add=fade=>{if(fade?.uid)set.set(fade.uid,fade);};
    for(const edge of ['before','after']){
      const fade=(edge==='before'?item.seg.fadeIn:item.seg.fadeOut).value;
      add(fade);
      if(fade?.crossfade){
        const pair=this.adjacent(item,edge);
        add(edge==='before'?pair?.left.fadeOut.value:pair?.right.fadeIn.value);
      }
    }
    return [...set.values()];
  }

  async applyFadeCurve() {
    const item=this.selected(),fades=this.selectedFades(item),shape=this.$('timeline-fade-shape').value,curvature=Number(this.$('timeline-fade-curve').value);
    if(!this.editablePiece(item)||!fades.length)throw Error('Select a clip with fades.');
    if(!Number.isFinite(curvature)||curvature<-1||curvature>1)throw Error('Enter curvature from -1 to 1.');
    await this.session.setFadeCurve(fades,{shape,curvature});
    const expected=new Set(fades.map(fade=>fade.uid));
    await Luna.settle(()=>{
      const fresh=item.lane.compiledClips.items.flatMap(seg=>[seg.fadeIn.value,seg.fadeOut.value]).filter(fade=>fade&&expected.has(fade.uid));
      return new Set(fresh.map(fade=>fade.uid)).size===expected.size&&fresh.every(fade=>fade.shape===shape&&Math.abs(fade.curvature-curvature)<.001);
    },'fade curve',{refresh:()=>item.lane.compiledClips.reload()});
  }

  healablePair(item,edge) {
    const pair=this.adjacent(item,edge);
    if(!pair||pair.leftClip.clipType.value!=='audio'||pair.rightClip.clipType.value!=='audio'||!pair.leftClip.sourceUid.value||pair.leftClip.sourceUid.value!==pair.rightClip.sourceUid.value)return undefined;
    const leftWhole=pair.left.start.value===pair.leftClip.start.value&&pair.left.stop.value===pair.leftClip.stop.value;
    const rightWhole=pair.right.start.value===pair.rightClip.start.value&&pair.right.stop.value===pair.rightClip.stop.value;
    if(!leftWhole||!rightWhole||Math.abs(pair.leftClip.sourceStop.value-pair.rightClip.sourceStart.value)>1024)return undefined;
    if(pair.lane.clips.items.some(clip=>clip.id!==pair.leftClip.id&&clip.id!==pair.rightClip.id&&clip.start.value<pair.right.stop.value&&clip.stop.value>pair.left.start.value))return undefined;
    return pair;
  }

  async healPair(edge) {
    const item=this.selected(),pair=this.healablePair(item,edge);
    if(!this.editablePiece(item)||!pair)throw Error('Choose adjoining segments that continue the same source audio.');
    const start=pair.left.start.value,stop=pair.right.stop.value;
    await pair.lane.heal(pair.edit-1,pair.edit);
    const found=()=>pair.lane.compiledClips.inOrder().find(seg=>seg.start.value===start&&seg.stop.value===stop);
    await Luna.settle(()=>!!found()&&!pair.lane.clips.byId(pair.rightClip.id),'heal separation',{refresh:async()=>{await pair.lane.clips.reload();await pair.lane.compiledClips.reload();}});
    this.selection={lane:pair.lane,clipUid:found().clipUid.value,start};
  }

  async mutePiece() {
    const item=this.selected();if(!item?.whole||typeof item.clip.muted.value!=='boolean')throw Error('Select a fully visible clip with a mute control.');
    await item.clip.setMuted(!item.clip.muted.value);
  }

  async setRange(edge) {
    const t=this.session.transport;
    const start=edge==='in'?this.cursor:t.loopStart.value,stop=edge==='out'?this.cursor:t.loopStop.value;
    // A single point may temporarily collapse the range; setting the second
    // endpoint completes it without moving the playhead.
    if(edge==='in')await t.setLoop(start,Math.max(start,stop??start));
    else await t.setLoop(Math.min(start??stop,stop),stop);
  }

  renderAdvancedControls(item,idle) {
    const editable=idle&&this.editablePiece(item);
    const isolated=editable&&this.isolatedPiece(item);
    const audio=isolated&&item.clip.clipType.value==='audio';
    const setDisabled=(id,disabled)=>{this.$(id).disabled=!!disabled;};
    const syncName=(id,key,name)=>{
      const input=this.$(id);
      if(input.dataset.key!==key){input.dataset.key=key;input.value=name??'';}
    };
    const tracks=this.availableTracks(),select=this.$('timeline-destination');
    const trackKey=JSON.stringify(tracks.map(track=>[track.id,track.name.value,track.playlistUid.value]));
    if(select.dataset.key!==trackKey){
      select.dataset.key=trackKey;
      select.replaceChildren(new Option('Choose track',''),...tracks.map(track=>new Option(track.name.value??track.id,track.id)));
    }
    if(!tracks.some(track=>track.id===this.destinationId))this.destinationId=item?.track.id??tracks[0]?.id??'';
    select.value=this.destinationId;
    const destination=this.destination(),lane=item?.lane??(destination&&this.session.playlistFor(destination));
    setDisabled('timeline-destination',!idle||!tracks.length);
    syncName('timeline-clip-name',item?item.clip.id+':'+item.clip.name.value:'',item?.clip.name.value);
    syncName('timeline-playlist-name',lane?lane.id+':'+lane.name.value:'',lane?.name.value);
    setDisabled('timeline-clip-name',!editable);setDisabled('timeline-rename',!editable);
    const playlistEditable=idle&&!!lane&&lane.frozen.value!==true&&this.availableTracks().some(track=>track.id===lane.trackUid.value);
    setDisabled('timeline-playlist-name',!playlistEditable);setDisabled('timeline-playlist-rename',!playlistEditable);
    setDisabled('timeline-cut',!isolated);setDisabled('timeline-clipboard-copy',!isolated);
    const canPaste=idle&&!!destination&&this.clipboard?.sessionId===this.session.uid&&this.clipboard?.format===this.trackFormat(destination);
    setDisabled('timeline-paste',!canPaste);
    setDisabled('timeline-duplicate',!editable);setDisabled('timeline-delete',!editable||!item?.whole);
    const transfer=editable&&!!destination&&destination.id!==item.track.id&&this.trackFormat(destination)===this.trackFormat(item.track);
    setDisabled('timeline-move-track',!transfer);setDisabled('timeline-copy-track',!transfer);
    setDisabled('timeline-nudge-step',!editable);setDisabled('timeline-nudge-left',!editable||item.seg.start.value<=(this.session.transport.arrangementStart.value??0));setDisabled('timeline-nudge-right',!editable);
    setDisabled('timeline-slip-ms',!audio);setDisabled('timeline-slip-left',!audio);setDisabled('timeline-slip-right',!audio);
    setDisabled('timeline-heal-prev',!editable||!this.healablePair(item,'before'));
    setDisabled('timeline-heal-next',!editable||!this.healablePair(item,'after'));
    const pair=this.crossfadePair(item);
    setDisabled('timeline-crossfade-edge',!editable);setDisabled('timeline-crossfade-ms',!editable||!pair);setDisabled('timeline-crossfade-align',!editable||!pair);
    setDisabled('timeline-crossfade',!editable||!pair);
    setDisabled('timeline-clear-crossfade',!editable||!pair||!pair.left.fadeOut.value?.crossfade);
    const fades=this.selectedFades(item),audioEdge=editable&&item.clip.clipType.value==='audio';
    setDisabled('timeline-fade-shape',!audioEdge);setDisabled('timeline-fade-curve',!audioEdge);
    setDisabled('timeline-apply-curve',!editable||!fades.length);
    this.$('timeline-crossfade-status').textContent=pair?(pair.leftClip.name.value??'Clip')+' → '+(pair.rightClip.name.value??'Clip'):'Choose a clip with an adjacent audio edit.';
    this.$('timeline-clipboard-status').textContent=this.clipboard?'Clipboard · '+this.clipboard.name+' · select destination and cursor.':'Copy or cut an isolated clip, choose a destination and set the cursor before pasting.';
  }

  renderControls() {
    if(!this.session)return;
    const item=this.selected(),idle=this.options.idle()&&!this.editing;
    const clipEditable=idle&&item?.track.frozen.value!==true;
    const tick=this.cursor;
    const inside=!!item&&tick>item.seg.start.value&&tick<item.seg.stop.value;
    const selected=this.$('timeline-selection');
    selected.textContent=item?(item.clip.name.value??item.clip.id)+' · '+this.map().formatBarBeat(item.seg.start.value)+' – '+this.map().formatBarBeat(item.seg.stop.value):'Tap a clip to select it';
    this.$('timeline-cursor').textContent=this.map().formatBarBeat(tick);
    for(const id of ['timeline-locate','timeline-set-in','timeline-set-out'])this.$(id).disabled=!idle;
    this.$('timeline-move').disabled=!clipEditable||!item||tick===item.seg.start.value;
    this.$('timeline-copy').disabled=!clipEditable||!item||tick===item.seg.start.value;
    this.$('timeline-split').disabled=!clipEditable||!inside;
    for(const id of ['timeline-trim-in','timeline-trim-out'])this.$(id).disabled=!clipEditable||!inside||!item?.whole;
    this.$('timeline-mute').disabled=!clipEditable||!item?.whole||typeof item.clip.muted.value!=='boolean';
    this.$('timeline-mute').setAttribute('aria-pressed',String(item?.clip.muted.value===true));
    const gainAllowed=!!item&&this.gainAllowed(item);
    const gainInput=this.$('timeline-gain');
    const gainKey=item?item.lane.id+':'+item.clip.id+':'+item.clip.gain.value:null;
    if(this.gainSelectionKey!==gainKey){
      gainInput.value=Number.isFinite(item?.clip.gain.value)?Number(item.clip.gain.value.toFixed(1)).toString():'';
      this.gainSelectionKey=gainKey;
    }
    for(const id of ['timeline-gain','timeline-gain-down','timeline-gain-up','timeline-gain-apply'])this.$(id).disabled=!clipEditable||!gainAllowed;
    const fadeIn=this.fadeAllowed(item,'in'),fadeOut=this.fadeAllowed(item,'out');
    this.$('timeline-fade-in').disabled=!clipEditable||!fadeIn||!inside;
    this.$('timeline-fade-out').disabled=!clipEditable||!fadeOut||!inside;
    const duration=edge=>{
      const fade=this.plainFade(item,edge);
      return fade?Math.round((this.map().seconds(fade.stop)-this.map().seconds(fade.start))*1000)+' ms':'—';
    };
    this.$('timeline-fade-readout').textContent='Fade in '+duration('in')+' · Fade out '+duration('out');
    this.$('timeline-clear-in').disabled=!clipEditable||!fadeIn||!this.plainFade(item,'in');
    this.$('timeline-clear-out').disabled=!clipEditable||!fadeOut||!this.plainFade(item,'out');
    const hint='Set the cursor inside the clip and tap Fade In or Fade Out. Clear removes a fade.';
    this.$('timeline-touch-hint').textContent=!idle?'Stop playback and exit record to edit.':!item?'Tap a clip to show drag handles.':this.$('timeline-mode').value==='move'?'Blue/body move · white trim · amber fades':'Navigate swipes · blue move · white trim · amber fades.';
    this.$('timeline-edit-hint').textContent=item?.clip.clipType.value==='audio'&&!gainAllowed?hint+' Clip gain requires a fully visible audio clip without overlaps.':hint;
    this.$('timeline-undo').disabled=!idle||this.session.canUndo.value!==true;
    this.$('timeline-redo').disabled=!idle||this.session.canRedo.value!==true;
    this.renderAdvancedControls(item,idle);
    this.quantize.render();
    this.advanced.render(item,idle);
  }
}
