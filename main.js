const $ = id => document.getElementById(id);
const palette = {amber:'#ffbb00',red:'#ff5149',green:'#58e878',cyan:'#42e6f5',blue:'#62a2ff',violet:'#b49aff',pink:'#ff77bd',white:'#f0f5f8'};
let luna, session, generation = 0, busy = false, disposed = false;
let sessionOff = [], rowOff = [], markerOff = [], playlistOff = [], globalOff = [];
let inputs = [], inputsGeneration = 0;
let stopPending = false, stopRequested = false, pendingAction;
let editingMarkerId = null;
let pendingCapture=null,lastRecording=null,lastTake=[],finalizingTake=false;
let gainServiceReady=false,takeMetadataStore=null,takeMetadataOff=[],takeEditorId='',takeDraftDirty=false;
let armModeNode=null,armModeReady=false;
let counterExpanded=false,expandedScroll=0,expandedSelection=null;
const markerColors = Object.entries(palette).map(([name,hex])=>({
  label:name[0].toUpperCase()+name.slice(1),value:(0xff000000 | parseInt(hex.slice(1),16))>>>0,
}));
const rows = new Map();
const controls = {
  'loop':'looping','pre-roll':'preRollEnabled','post-roll':'postRollEnabled',
  'count-in':'countInEnabled','click-record':'clickDuringRecord','click-play':'clickDuringPlay','click-count':'clickDuringCountIn','merge-midi':'mergeMidi',
};
const consoleOptions={
  connected:()=>connected(),canChange:()=>connected()&&!busy&&!stopPending&&!finalizingTake,
  idle:()=>stopped()&&!busy&&!stopPending&&!finalizingTake,
  transportStopped:()=>stopped(),
  action:(fn,label)=>void action(fn,label),report:say,
  trackAllowed:(channel,keepArmed=false)=>trackFocus.allows(channel,keepArmed),
  trackViewFocused:()=>!!trackFocus.state&&trackFocus.state.mode!=='all',
  fullShapeClick:()=>subdivision.fullShape()
};
const subdivision=new RemoteSubdivision({...consoleOptions,changed:()=>renderTransport()});
const profileSetup=new RemoteUserPrefs(consoleOptions);
const trackFocus=new RemoteTrackFocus({...consoleOptions,changed:()=>{
  for(const row of rows.values())renderRow(row);
  mixer.focusChanged();
  timelineView.focusChanged();
}});
const studio=new RemoteStudio(consoleOptions);
const compView=new RemoteCompView({...consoleOptions,changed:()=>renderTransport()});
const mixer=new RemoteMixer(consoleOptions);
const clipTrace=new RemoteClipTrace({...consoleOptions,changed:()=>renderTransport(),showChannel:channel=>mixer.revealChannel(channel)});
const cues=new RemoteCues(consoleOptions);
const timelineView=new RemoteTimeline(consoleOptions);
const performanceView=new RemotePerformance({...consoleOptions,
  punchRange:s=>{
    const from=$('punch-in').value,to=$('punch-out').value;
    if(from&&to)try{return RemoteLogic.markerRange(s,from,to);}catch{}
  },
  modeChanged:open=>{
    if(open){closeCounterLocation();mixer.deactivate();cues.deactivate();timelineView.deactivate();}
    renderTransport();
  }
});
function say(message='', error=false) {
  $('message').textContent = message;
  $('message').classList.toggle('error',error);
}
function connected() { return !!session && luna?.status.value === 'connected' && !disposed; }
function stopped() { return connected() && session.transport.playing.value === false && session.transport.recordEnabled.value !== true && session.transport.countingIn.value !== true && session.transport.punchedIn.value !== true; }
function pressed(button,on) { button.setAttribute('aria-pressed',String(on === true)); }
function readableTick(s,tick) {
  if (!Number.isFinite(tick)) return '—';
  try { const b=s.musical.timeline.barBeat(tick); return b ? `${b.bar}|${b.beat}` : '—'; } catch { return '—'; }
}
function position(s) {
  const t=s.transport, b=t.location.value?.bar_beat;
  return {bar:Number.isFinite(b?.bar)?String(b.bar):'—',beat:Number.isFinite(b?.beat)?String(b.beat):'—',
    state:t.countingIn.value?'Count-in':t.punchedIn.value?'Recording':t.playing.value?'Playing':'Stopped',
    playing:t.playing.value===true};
}
function renderCounter() {
  if (!connected()) {
    drawDigits('bar','—');drawDigits('beat','—');paintPulse({state:'Stopped'});
    $('state').textContent='OFFLINE';$('tempo-meter').textContent='— BPM · —/—';$('marker-position').textContent='—';$('play-time').textContent='—';
    return;
  }
  const t=session.transport,p=position(session);
  drawDigits('bar',p.bar);drawDigits('beat',p.beat);paintPulse(p);
  const state=RemoteLogic.state(t);
  $('state').textContent=state;document.body.dataset.state=state.toLowerCase();
  $('marker-position').textContent=readableTick(session,RemoteLogic.markerTick(session));
  try{$('play-time').textContent=Luna.formatMinSec(t.seconds,{fraction:1});}catch{$('play-time').textContent='—';}
  const bpm=t.tempo.value, meter=t.timeSignature.value;
  $('tempo-meter').textContent=`${Number.isFinite(bpm)?Number(bpm.toFixed(2)):'—'} BPM · ${meter?.numerator??'—'}/${meter?.denominator??'—'}`;
}
const rollSettings = [['pre','preRoll'],['post','postRoll']];
function rollOptions(select,prop) {
  const parsed=Luna.parseRollDuration(prop?.value);
  const current=parsed&&Object.values(parsed).every(n=>n>=0)?Luna.formatRollDuration(parsed):'0,0,0';
  if(select.dataset.current===current)return;
  select.dataset.current=current;
  const values=['0,0,0',...[1,2,3,4].map(beats=>Luna.formatRollDuration({beats})),
    ...[1,2,3,4,6,8,12,16].map(bars=>Luna.formatRollDuration({bars}))];
  if(!values.includes(current))values.push(current);
  const fragment=document.createDocumentFragment();
  for(const value of values){
    const {bars,beats,ticks}=Luna.parseRollDuration(value);
    const text=[bars&&bars+' bar'+(bars===1?'':'s'),beats&&beats+' beat'+(beats===1?'':'s'),ticks&&ticks+' ticks'].filter(Boolean).join(' · ')||'0 bars';
    fragment.append(new Option(text,value));
  }
  fragment.append(new Option('Custom…','custom'));
  select.replaceChildren(fragment);select.value=current;
}
function closeRollEditor(prefix){
  $(prefix+'-custom').hidden=true;
  const select=$(prefix+'-length');
  select.value=select.dataset.current||'0,0,0';
}
function renderTransport() {
  const online=connected(), t=session?.transport;
  const changing=busy || stopPending || finalizingTake || !online, idle=stopped() && !changing;
  const gainRunning=autoGainRunning(),auditioning=!!clipTrace.state()?.audition||compView.active();
  document.body.classList.toggle('connected',online);
  $('home').disabled=!idle;
  $('counter-locate').setAttribute('aria-disabled',String(!idle));
  $('counter-location').disabled=!idle;
  $('counter-location-go').disabled=!idle;
  if(!online||t?.playing.value===true||t?.recordEnabled.value===true)closeCounterLocation();
  const armAvailable=online&&armModeReady&&luna.activeAudioEngine.engineType.value==='apollo'&&luna.activeAudioEngine.enabled.value===true&&typeof luna.gui.armMode.value==='boolean';
  const armOn=armAvailable&&luna.gui.armMode.value===true;
  pressed($('arm-mode'),armOn);
  $('arm-mode').disabled=!idle||!armAvailable;
  $('arm-mode').textContent=armOn?'ARM ON':'ARM';
  $('arm-mode').title=armAvailable?'Accelerated Realtime Monitoring · Toggle while stopped':'ARM requires LUNA in Apollo mode.';
  $('arm-mode').setAttribute('aria-label',armAvailable?'Accelerated Realtime Monitoring (ARM)':'ARM unavailable in current audio engine');
  $('record-again').disabled=!idle||gainRunning||!lastRecording||!!(online&&RemoteLogic.problems(session));
  $('audition-take').disabled=!idle||!lastTake.length;
  $('last-take-summary').textContent=finalizingTake?'Waiting for LUNA to finish the take…':
    online&&lastTake.length?`Last take · ${readableTick(session,Math.min(...lastTake.map(t=>t.start)))} → ${readableTick(session,Math.max(...lastTake.map(t=>t.end)))} · ${lastTake.length} track${lastTake.length===1?'':'s'}`:
    lastRecording?'Last recording range available. No separate take found to audition.':'Record a take to enable these controls.';
  $('undo').disabled=!idle||session?.canUndo.value!==true;
  $('mix-undo').disabled=$('undo').disabled;
  $('redo').disabled=!idle||session?.canRedo.value!==true;
  $('mix-redo').disabled=$('redo').disabled;
  $('save-session').disabled=!idle;
  for(const control of $('bookmark-form').elements)control.disabled=!idle;
  for(const id of ['back-bar','forward-bar','back-time','forward-time','jump-mode','jump-location','jump-go'])$(id).disabled=!idle;
  $('play').disabled=!idle;
  // Stop is available even while a start command is awaiting its response.
  $('stop').disabled=!online||stopPending;
  const recEnabled=online&&t.recordEnabled.value===true;
  const canPunch=online&&t.playing.value===true&&t.countingIn.value!==true;
  $('record').disabled=changing||(!recEnabled&&auditioning)||(!recEnabled&&gainRunning)||(!recEnabled&&(!(idle||canPunch)||!!RemoteLogic.problems(session)));
  $('record-label').textContent=recEnabled?(t.countingIn.value?'Cancel Rec':t.playing.value?'Punch Out':'Cancel Rec'):canPunch?'Punch In':online&&t.looping.value?'Loop Rec':'Record';
  $('record').classList.toggle('active',online&&t.recordEnabled.value===true);
  $('play').classList.toggle('active',online&&t.playing.value===true);
  for(const [id,key] of Object.entries(controls)){
    pressed($(id),t?.[key].value);$(id).disabled=!idle || typeof t?.[key].value!=='boolean';
  }
  for(const id of ['click-play','click-record']){
    const shape=subdivision.fullShape();
    if(shape)$(id).disabled=true;
    $(id).title=shape?'Choose LUNA Click or LUNA + Shape to edit native click playback flags.':'';
  }
  for(const [prefix,key] of rollSettings){
    const select=$(prefix+'-length'),form=$(prefix+'-custom');
    select.disabled=!idle;
    rollOptions(select,t?.[key]);
    if(!form.hidden)select.value='custom';
    for(const control of form.elements)control.disabled=!idle;
  }
  $('take-length').disabled=!idle;
  $('prev-marker').disabled=!idle;$('next-marker').disabled=!idle;
  $('refresh-inputs').disabled=changing;
  if(online){
    const armed=RemoteLogic.armedTracks(session);
    $('armed-summary').textContent=armed.length?`ARMED · ${armed.map(x=>x.name.value||x.id).join(', ')}`:'No tracks armed';
    $('record-problem').textContent=armed.length?RemoteLogic.problems(session):'';
    $('record-problem').hidden=!$('record-problem').textContent;
    $('record-range').textContent=`Range ${readableTick(session,t.loopStart.value)} → ${readableTick(session,t.loopStop.value)}`;
    const start=t.playing.value?t.location.value?.tick:t.playStart.value,from=t.loopStart.value,to=t.loopStop.value;
    const validLoop=t.looping.value===true&&Number.isFinite(from)&&Number.isFinite(to)&&from<to;
    $('range-summary').textContent=validLoop?'Loop range':Number.isFinite(start)&&Number.isFinite(from)&&Number.isFinite(to)&&from<=start&&start<to?(t.looping.value?'Loop range':'Current range'):t.playing.value&&Number.isFinite(from)&&Number.isFinite(to)&&from<to?'Outside range':$('take-length').value+' min fallback';
    $('record').title=recEnabled?'Punch out or cancel record':auditioning?'Stop the audition before recording':gainRunning?'Finish or stop Auto Gain before recording':RemoteLogic.problems(session)|| (canPunch?'Punch in while playback rolls':t.looping.value?'Loop record repeated takes':'Start recording');
  }else{
    $('armed-summary').textContent='No connection';$('record-problem').hidden=true;
    $('record-range').textContent='Range —';
  }
  for(const r of rows.values())renderRow(r);
  renderInput();renderTakeControls();renderMarkerForm();renderPunchControls();renderTrackCreation();renderAutoGain();renderTakeManager();
  if(online&&!counterExpanded&&!performanceView.open&&!$('mixer-panel').hidden)mixer.activate(session,luna);
  mixer.refreshAvailability();
  if(online&&!counterExpanded&&!performanceView.open&&!$('cues-panel').hidden)cues.activate(session);
  cues.refreshAvailability();
  if(online&&!counterExpanded&&!performanceView.open&&!$('timeline-panel').hidden)timelineView.activate(session,luna);
  timelineView.renderControls();
  trackFocus.renderAvailability();
  profileSetup.renderAvailability();
  subdivision.renderAvailability();
  clipTrace.renderAvailability();
  performanceView.schedule();
  studio.render();
  compView.availability();
  for(const b of $('marker-list').querySelectorAll('.marker-row'))b.disabled=!idle;
  for(const b of $('marker-list').querySelectorAll('.marker-edit'))b.disabled=changing;
}
async function action(fn,label){
  if(!connected()||busy||stopPending||finalizingTake)return;
  const s=session,ticket=generation;
  stopRequested=false;busy=true;
  say(label+'…');renderTransport();
  const task=(async()=>fn(s,()=>ticket===generation&&connected()&&!stopRequested))();
  pendingAction=task;
  try{
    await task;
    if(ticket===generation&&connected()&&!stopRequested)say(['Record','Play','Punch In','Punch Out','Punch Record','Loop Rec','Loop Record','Record Again','Audition Last Take'].includes(label)?label+' requested':label+' complete');
  }catch(error){
    if(ticket===generation&&!stopRequested)say(error?.message||String(error),true);
  }finally{
    if(ticket===generation){busy=false;pendingAction=undefined;renderTransport();renderCounter();}
  }
}
function bindButton(id,fn,label){$(id).addEventListener('click',()=>void action(fn,label));}
async function stopNow(){
  if(!connected()||stopPending)return;
  const s=session,ticket=generation,prior=pendingAction;
  stopRequested=true;stopPending=true;say('Stopping…');renderTransport();
  try{
    await RemoteLogic.stop(s);
    await compView.audition?.stop();
    // A Record/Play request already sent may finish after Stop was pressed.
    // Recheck only after that request settles; do not start or retry a take.
    if(prior)await prior.catch(()=>{});
    if(ticket===generation&&connected()){
      if(s.transport.playing.value||s.transport.recordEnabled.value)await RemoteLogic.stop(s);
      say('Stopped');
    }
  }catch(error){if(ticket===generation)say(error.message,true);}
  finally{if(ticket===generation){stopPending=false;renderTransport();renderCounter();}}
}
// Capture the baseline just before the actual native record command.
async function beginCapture(s,start,mayStart){
  if(!mayStart())return;
  pendingCapture=null;
  try{
    const plan=await RemoteLogic.capturePlan(s,start);
    if(mayStart()&&session===s){
      if(s.transport.playing.value===true&&Number.isFinite(s.transport.location.value?.tick))plan.start=s.transport.location.value.tick;
      pendingCapture=plan;
    }
  }catch(error){
    // Recording must remain usable if LUNA cannot enumerate the take baseline.
    console.warn('Take tracking:',error);
  }
}
async function finalizeCapture(s,ticket,plan){
  finalizingTake=true;renderTransport();
  try{
    let takes=[];
    const deadline=Date.now()+2500;
    await new Promise(resolve=>setTimeout(resolve,250));
    // LUNA finalizes clips and playlist versions asynchronously after stop.
    do{
      if(ticket!==generation||session!==s||!connected())return;
      takes=await RemoteLogic.findRecordedTake(s,plan);
      if(takes.length===plan.entries.length&&(!plan.looping||Date.now()>=deadline-1750))break;
      if(Date.now()>=deadline)break;
      await new Promise(resolve=>setTimeout(resolve,200));
    }while(true);
    if(ticket!==generation||session!==s||!connected())return;
    lastTake=takes;
    lastRecording={...plan,start:takes.length&&!plan.looping?Math.min(...takes.map(t=>t.start)):plan.start};
  }catch(error){
    if(ticket===generation){lastTake=[];lastRecording=plan;console.warn('Take finalization:',error);}
  }finally{
    if(ticket===generation){finalizingTake=false;renderTransport();}
  }
}
function recordAction(label,fn){
  void action(async(s,mayStart)=>{
    try{
      if((clipTrace.state()?.audition||compView.active())&&!s.transport.recordEnabled.value)throw Error('Stop the audition before recording.');
      await fn(s,mayStart,start=>beginCapture(s,start,mayStart));
    }
    catch(error){if(session===s&&!s.transport.recordEnabled.value&&!s.transport.punchedIn.value)pendingCapture=null;throw error;}
  },label);
}
bindButton('play',s=>s.transport.play(),'Play');
$('stop').addEventListener('click',()=>void stopNow());
bindButton('home',s=>RemoteLogic.locate(s,s.transport.arrangementStart.value??0),'Return to start');
$('record').addEventListener('click',()=>{
  const label=$('record-label').textContent;
  recordAction(label,(s,mayStart,beforeRecord)=>RemoteLogic.toggleRecord(s,Number($('take-length').value),mayStart,beforeRecord));
});
$('record-again').addEventListener('click',()=>{
  const plan=lastRecording;
  recordAction('Record Again',(s,mayStart,beforeRecord)=>RemoteLogic.recordAgain(s,plan,mayStart,beforeRecord));
});
bindButton('audition-take',(s,mayPlay)=>RemoteLogic.auditionTake(s,lastTake,mayPlay),'Audition Last Take');
bindButton('undo',s=>{RemoteLogic.requireStopped(s);return s.undo();},'Undo');
bindButton('redo',s=>{RemoteLogic.requireStopped(s);return s.redo();},'Redo');
bindButton('mix-undo',s=>{RemoteLogic.requireStopped(s);return s.undo();},'Undo');
bindButton('mix-redo',s=>{RemoteLogic.requireStopped(s);return s.redo();},'Redo');
$('save-session').addEventListener('click',()=>{
  $('bookmark-form').hidden=false;
  $('bookmark-name').focus();
});
$('bookmark-cancel').addEventListener('click',()=>{$('bookmark-form').hidden=true;});
$('bookmark-form').addEventListener('submit',event=>{
  event.preventDefault();
  const name=$('bookmark-name').value,notes=$('bookmark-notes').value;
  void action(async s=>{
    await RemoteLogic.saveBookmark(s,name,notes);
    if(session===s){$('bookmark-form').hidden=true;$('bookmark-name').value='';$('bookmark-notes').value='';}
  },'Save Bookmark');
});
function updateExpandedViewport(){
  if(!counterExpanded)return;
  const viewport=window.visualViewport;
  const width=Math.floor(viewport?.width||window.innerWidth);
  const height=Math.floor(viewport?.height||window.innerHeight);
  if(width<=0||height<=0)return;
  const style=document.documentElement.style;
  style.setProperty('--counter-screen-width',width+'px');
  style.setProperty('--counter-screen-height',height+'px');
  style.setProperty('--counter-screen-top',Math.round(viewport?.offsetTop??0)+'px');
  style.setProperty('--counter-screen-left',Math.round(viewport?.offsetLeft??0)+'px');
  document.body.classList.toggle('expanded-portrait',height>=width);
  document.body.classList.toggle('expanded-compact',height<450);
  document.body.classList.toggle('expanded-tiny',height<270);
}
window.addEventListener('resize',updateExpandedViewport);
window.visualViewport?.addEventListener('resize',updateExpandedViewport);
window.visualViewport?.addEventListener('scroll',updateExpandedViewport);

function toggleCounterExpanded(){
  counterExpanded=!counterExpanded;
  const button=$('counter-expand');
  button.setAttribute('aria-pressed',String(counterExpanded));
  button.setAttribute('aria-label',counterExpanded?'Return to standard view':'Expand Bar and Beat tracking view');
  button.textContent=counterExpanded?'⤡ Standard':'⤢ Expand';
  if(counterExpanded){
    expandedScroll=window.scrollY;
    expandedSelection=session&&timelineView.selection?{sessionId:session.uid,selection:timelineView.selection}:null;
    mixer.deactivate();cues.deactivate();timelineView.deactivate();
  }
  document.body.classList.toggle('counter-expanded',counterExpanded);
  renderTransport();
  renderCounter();
  if(counterExpanded){
    window.scrollTo(0,0);
    updateExpandedViewport();
    requestAnimationFrame(updateExpandedViewport);
  }else{
    document.body.classList.remove('expanded-portrait','expanded-compact','expanded-tiny');
    for(const name of ['--counter-screen-width','--counter-screen-height','--counter-screen-top','--counter-screen-left'])document.documentElement.style.removeProperty(name);
    if(expandedSelection?.sessionId===session?.uid&&expandedSelection?.selection&&timelineView.session===session){
      timelineView.selection=expandedSelection.selection;timelineView.schedule();
    }
    expandedSelection=null;
    requestAnimationFrame(()=>window.scrollTo(0,expandedScroll));
  }
}
$('counter-expand').addEventListener('click',toggleCounterExpanded);
function closeCounterLocation(){
  $('counter-location-form').hidden=true;
  $('counter-location').value='';
  $('counter-locate').setAttribute('aria-expanded','false');
}
function openCounterLocation(){
  if(!consoleOptions.idle()){
    say('Stop playback and exit record before locating.',true);
    return;
  }
  $('counter-location-form').hidden=false;
  $('counter-locate').setAttribute('aria-expanded','true');
  $('counter-location').focus();
}
$('counter-locate').addEventListener('click',openCounterLocation);
$('counter-locate').addEventListener('keydown',event=>{
  if(event.key==='Enter'||event.key===' '){event.preventDefault();openCounterLocation();}
});
$('counter-location-cancel').addEventListener('click',closeCounterLocation);
$('counter-location-form').addEventListener('keydown',event=>{
  if(event.key==='Escape'){event.preventDefault();closeCounterLocation();}
});
$('counter-location-form').addEventListener('submit',event=>{
  event.preventDefault();
  const value=$('counter-location').value;
  void action(async s=>{
    await RemoteLogic.jump(s,'bar',value);
    if(session===s)closeCounterLocation();
  },'Locate');
});
for(const [id,mode,amount] of [['back-bar','bar-step',-1],['forward-bar','bar-step',1],['back-time','seconds-step',-10],['forward-time','seconds-step',10]])bindButton(id,s=>RemoteLogic.jump(s,mode,amount),'Locate');
$('jump-mode').addEventListener('change',()=>{$('jump-location').value='';$('jump-location').placeholder=$('jump-mode').value==='bar'?'4 1 234':'1:25.5';});
$('jump-form').addEventListener('submit',event=>{
  event.preventDefault();
  const mode=$('jump-mode').value,value=$('jump-location').value;
  void action(s=>RemoteLogic.jump(s,mode,value),'Locate');
});
for(const [id,key] of Object.entries(controls))bindButton(id,s=>{
  if(['click-play','click-record'].includes(id)&&subdivision.fullShape())throw Error('Choose LUNA Click or LUNA + Shape to edit native click flags.');
  return s.transport[key].set(!s.transport[key].value);
},$(id).textContent);
for(const [prefix,key] of rollSettings){
  const select=$(prefix+'-length'),form=$(prefix+'-custom');
  const label=prefix==='pre'?'Set pre-roll':'Set post-roll';
  select.addEventListener('change',()=>{
    const value=select.value;
    if(value==='custom'){
      const roll=Luna.parseRollDuration(session?.transport[key].value)||{bars:0,beats:0,ticks:0};
      for(const part of ['bars','beats','ticks'])$(prefix+'-'+part).value=roll[part];
      form.hidden=false;
      return;
    }
    form.hidden=true;
    // Reset the options from the confirmed model even when a write fails.
    select.dataset.current='';
    void action(s=>RemoteLogic.setRollDuration(s,key,value),label);
  });
  $(prefix+'-cancel').addEventListener('click',()=>closeRollEditor(prefix));
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const roll=Object.fromEntries(['bars','beats','ticks'].map(part=>[part,$(prefix+'-'+part).valueAsNumber]));
    let value;
    try{
      if(!Object.values(roll).every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('Enter nonnegative whole bars, beats and ticks.');
      value=Luna.formatRollDuration(roll);
    }catch(error){say(error.message,true);return;}
    closeRollEditor(prefix);
    void action(s=>RemoteLogic.setRollDuration(s,key,value),label);
  });
}
function element(tag,className,text){
  const e=document.createElement(tag);if(className)e.className=className;if(text!==undefined)e.textContent=text;return e;
}
function renderRow(r){
  const t=r.track, selected=(session?.context.selectionTracks.value??[]).includes(t.id);
  const name=t.name.value||'Unnamed track';
  const err=t.inputError.value||t.midiInputError.value;
  const input=inputs.find(i=>i.uid===t.inputNodeUid.value);
  r.name.textContent=name;r.name.title=name;
  r.input.textContent=err?'Input error: '+err:input?.name||(typeof t.inputDesc.value==='string'?t.inputDesc.value:'')||(t.trackType.value==='instrument'?'MIDI / Instrument':t.inputNodeUid.value?'Assigned input':'No input');
  r.input.classList.toggle('problem',!!err||t.trackType.value==='audio'&&!t.inputNodeUid.value);
  r.selected.checked=selected;r.root.classList.toggle('selected',selected);
  r.selected.setAttribute('aria-label','Select '+name);
  r.arm.setAttribute('aria-label','Record enable '+name);pressed(r.arm,t.recordEnabled.value);
  r.monitor.setAttribute('aria-label','Input monitor '+name);pressed(r.monitor,t.inputMonitor.value);
  r.monitor.textContent=t.inputMonitoring.value===true?'IN ✓':'IN';
  const idle=stopped()&&!busy&&!stopPending&&!finalizingTake;
  r.arm.disabled=!idle||!RemoteLogic.recordControlAvailable(t,'recordEnabled');
  r.monitor.disabled=!idle||!RemoteLogic.recordControlAvailable(t,'inputMonitor');
  r.selected.disabled=!connected()||busy||stopPending;
  const search=$('track-search').value.toLowerCase();
  r.root.hidden=(!name.toLowerCase().includes(search))||($('armed-only').checked&&t.recordEnabled.value!==true)||!trackFocus.allows(t,true);
}
function drawMeter(r){
  const levels=r.track.meter.level.value??[], clips=r.track.meter.clip.value??[];
  const peak=Math.max(0,...levels.filter(Number.isFinite));
  r.fill.style.width=`${Math.min(1,peak)*100}%`;
  r.meter.classList.toggle('clip',clips.some(v=>v>0));
}
function warmArmedClips(track){
  if(!connected()||track.recordEnabled.value!==true)return;
  const playlist=session.playlists.byId(track.playlistUid.value);
  if(playlist)void playlist.clips.load().catch(error=>console.warn('Take baseline:',error));
}
function buildRows(){
  rowOff.splice(0).forEach(off=>off());rows.clear();$('track-list').replaceChildren();
  if(!connected())return;
  const tracks=RemoteLogic.recordTracks(session).sort((a,b)=>(a.order.value??0)-(b.order.value??0));
  for(const track of tracks){
    const root=element('div','track-row'), detail=element('div','track-detail');
    const selected=element('input','track-select');selected.type='checkbox';
    const info=element('div','track-info'), name=element('div','track-name'), input=element('div','track-input');
    const meter=element('div','meter'),fill=element('i');meter.append(fill);meter.setAttribute('aria-label','Track level');
    info.append(name,input,meter);detail.append(selected,info);
    const arm=element('button','arm','REC'),monitor=element('button','monitor','IN');
    root.append(detail,arm,monitor);$('track-list').append(root);
    const r={track,root,selected,name,input,meter,fill,arm,monitor};rows.set(track.id,r);
    selected.addEventListener('change',()=>{const checked=selected.checked;void action(s=>RemoteLogic.selectTrack(s,track,checked),'Track selection');});
    arm.addEventListener('click',()=>void action((s,valid)=>RemoteLogic.toggleRecordControl(track,'recordEnabled',()=>valid()&&stopped()),'Track arm'));
    monitor.addEventListener('click',()=>void action((s,valid)=>RemoteLogic.toggleRecordControl(track,'inputMonitor',()=>valid()&&stopped()),'Input monitor'));
    for(const prop of [track.name,track.recordEnabled,track.inputMonitor,track.inputMonitoring,track.inputNodeUid,track.inputDesc,track.inputError,track.midiInputError,track.frozen,track.enabled,track.playlistUid,track.supportsAutoGain])
      rowOff.push(prop.onChange(()=>{renderRow(r);renderTransport();}));
    rowOff.push(track.meter.onChange(()=>{if(!document.hidden&&!root.hidden&&!$('tracks-panel').hidden)drawMeter(r);}));
    rowOff.push(track.meter.clip.onChange(()=>{if(!document.hidden&&!root.hidden&&!$('tracks-panel').hidden)drawMeter(r);}));
    rowOff.push(track.recordEnabled.onChange(()=>warmArmedClips(track)),track.playlistUid.onChange(()=>warmArmedClips(track)),track.comments.onChange(()=>{if(!RemoteLogic.isRecordTrack(track))buildRows();}));
    warmArmedClips(track);renderRow(r);drawMeter(r);
  }
  if(!tracks.length)$('track-list').append(element('p','empty','No recordable tracks in this session.'));
  renderTransport();
}
function selectedTakeTracks(){return connected()?RemoteLogic.selectedTracks(session):[];}
function renderTakeControls(){
  const tracks=selectedTakeTracks(), single=tracks.length===1?tracks[0]:undefined;
  const ready=stopped()&&!busy&&!stopPending&&!finalizingTake;
  const valid=tracks.length>0&&tracks.every(track=>track.frozen.value!==true&&track.enabled.value!==false);
  $('take-selection').textContent=tracks.length?`Selected · ${tracks.map(t=>t.name.value||t.id).join(', ')}`:'Select tracks for playlists or duplication';
  $('take-actions').hidden=!tracks.length;
  $('new-playlist').disabled=!ready||!valid;
  $('duplicate-track').disabled=!ready||!valid;
  $('duplicate-track').textContent=tracks.length>1?`Duplicate ${tracks.length} Tracks (Empty)`:'Duplicate Track (Empty)';
  $('playlist-controls').hidden=!single;
  const select=$('playlist-select');
  const takes=single?RemoteLogic.playlistsFor(session,single):[];
  const active=single?.playlistUid.value;
  const activeIndex=takes.findIndex(p=>p.id===active);
  const key=JSON.stringify([single?.id,active,takes.map(p=>[p.id,p.name.value,p.version.value])]);
  if(select.dataset.key!==key){
    select.dataset.key=key;
    select.replaceChildren();
    if(activeIndex<0)select.append(new Option('Loading active playlist…',''));
    for(const take of takes){
      const version=take.version.value;
      const name=take.name.value || (Number.isFinite(version)?`V${version}`:'Playlist');
      select.append(new Option(take.id===active?`${name} (active)`:name,take.id));
    }
    select.value=activeIndex>=0?active:'';
  }
  select.disabled=!ready||!valid||takes.length<2||activeIndex<0;
  $('previous-playlist').disabled=!ready||!valid||activeIndex<1;
}
function watchPlaylists(){
  playlistOff.splice(0).forEach(off=>off());
  if(!connected())return;
  for(const playlist of session.playlists.items){
    for(const prop of [playlist.name,playlist.trackUid,playlist.version])playlistOff.push(prop.onChange(()=>{renderTakeControls();renderTakeManager();}));
  }
  renderTakeControls();renderTakeManager();
}
$('new-playlist').addEventListener('click',()=>{
  const ids=selectedTakeTracks().map(t=>t.id);
  void action(s=>RemoteLogic.newPlaylists(s,ids),'New playlist');
});
$('duplicate-track').addEventListener('click',()=>{
  const tracks=selectedTakeTracks();
  if(!tracks.length)return;
  const ids=tracks.map(t=>t.id);
  void action((s,mayContinue)=>RemoteLogic.duplicateEmptyTracks(s,ids,mayContinue),ids.length===1?'Duplicate empty track':'Duplicate empty tracks');
});
$('playlist-select').addEventListener('change',()=>{
  const track=selectedTakeTracks()[0],id=$('playlist-select').value;
  if(!track||!id)return;
  void action(s=>RemoteLogic.recallPlaylist(s,track.id,id),'Recall playlist');
});
$('previous-playlist').addEventListener('click',()=>{
  const track=selectedTakeTracks()[0];
  if(!track)return;
  const takes=RemoteLogic.playlistsFor(session,track);
  const index=takes.findIndex(p=>p.id===track.playlistUid.value);
  if(index<1)return;
  void action(s=>RemoteLogic.recallPlaylist(s,track.id,takes[index-1].id),'Recall previous playlist');
});
function renderInput(){
  const select=$('input-source');
  const id=session?.context.lastSelectedTrack.value;
  const track=connected()?session.tracks.byId(id):undefined;
  const audio=track?.trackType.value==='audio';
  $('input-label').textContent=audio?`Audio input · ${track.name.value??'Track'}`:'Select an audio track to assign its input';
  const current=audio?track.inputNodeUid.value??'':'';
  const available=audio?inputs.filter(i=>i.stemFormat===track.stemFormat.value):[];
  const key=JSON.stringify([id,current,available.map(i=>[i.uid,i.name])]);
  if(select.dataset.key!==key&&document.activeElement!==select){
    select.dataset.key=key;select.replaceChildren(new Option(current?'Current assignment':'Choose input',''));
    if(current&&!available.some(i=>i.uid===current))select.append(new Option('Current input',current));
    for(const i of available)select.append(new Option(i.name,i.uid));
    select.value=current;
  }
  select.disabled=!stopped()||busy||stopPending||!audio||!available.length;
}
async function loadInputs(){
  if(!connected())return;
  const ticket=++inputsGeneration,s=session;
  try{
    const data=await luna.audioInputs();
    if(disposed||ticket!==inputsGeneration||s!==session)return;
    inputs=data;renderTransport();
  }catch(error){if(s===session&&ticket===inputsGeneration)say('Could not load device inputs: '+error.message,true);}
}
$('refresh-inputs').addEventListener('click',()=>void loadInputs());
$('input-source').addEventListener('change',()=>{const uid=$('input-source').value,trackId=session?.context.lastSelectedTrack.value;void action(async s=>{
  const track=s.tracks.byId(trackId);
  const input=inputs.find(i=>i.uid===uid&&i.stemFormat===track?.stemFormat.value);
  if(!track||track.trackType.value!=='audio'||!input)throw Error('Select a matching audio input.');
  await track.inputNodeUid.set(input.uid);
},'Assign input');});
function renderTrackCreation(){
  const idle=stopped()&&!busy&&!stopPending&&!finalizingTake;
  $('open-new-track').disabled=!idle;
  const format=$('new-track-format').value,select=$('new-track-input');
  const available=format==='instrument'?[]:inputs.filter(input=>input.stemFormat===format);
  const key=JSON.stringify([format,available.map(i=>[i.uid,i.name])]);
  if(select.dataset.key!==key){
    const prior=select.value;
    select.dataset.key=key;
    select.replaceChildren(new Option(format==='instrument'?'Instrument input in LUNA':'Assign later',''));
    for(const input of available)select.append(new Option(input.name,input.uid));
    select.value=available.some(i=>i.uid===prior)?prior:'';
  }
  for(const control of $('new-track-form').elements)control.disabled=!idle;
  select.disabled=!idle||!available.length;
  $('new-track-arm').disabled=!idle||!select.value||format==='instrument';
  if(!select.value||format==='instrument')$('new-track-arm').checked=false;
}
$('new-track-color').append(new Option('LUNA default',''),...markerColors.map(c=>new Option(c.label,String(c.value))));
$('open-new-track').addEventListener('click',()=>{
  $('new-track-form').hidden=false;$('new-track-name').focus();renderTrackCreation();void loadInputs();
});
$('new-track-cancel').addEventListener('click',()=>{$('new-track-form').hidden=true;});
$('new-track-format').addEventListener('change',renderTrackCreation);
$('new-track-input').addEventListener('change',renderTrackCreation);
$('new-track-form').addEventListener('submit',event=>{
  event.preventDefault();
  const format=$('new-track-format').value,color=$('new-track-color').value;
  const options={name:$('new-track-name').value,trackType:format==='instrument'?'instrument':'audio',
    stemFormat:format==='instrument'?'stereo':format,inputUid:$('new-track-input').value,color:color?Number(color):null,arm:$('new-track-arm').checked};
  void action(async(s,mayContinue)=>{
    const currentInputs=await luna.audioInputs();
    await RemoteLogic.createTrack(s,options,currentInputs,mayContinue);
    if(session===s){$('new-track-form').hidden=true;$('new-track-name').value='';$('new-track-arm').checked=false;}
  },'Create track');
});
function selectedAutoGainTrack(){
  const tracks=selectedTakeTracks();
  return tracks.length===1?tracks[0]:undefined;
}
function activeGainChannel(){
  if(!connected()||!gainServiceReady)return undefined;
  const channels=luna.autoGain.channels.items.filter(c=>c.sessionUid.value===session.uid);
  const selected=selectedAutoGainTrack();
  return channels.find(c=>c.channelUid.value===selected?.id)??channels[0];
}
function autoGainRunning(){
  if(!connected()||!gainServiceReady||!activeGainChannel())return false;
  return ['waiting_for_signal','listening','overload','adjusting_gain'].includes(luna.autoGain.status.value);
}
function renderAutoGain(){
  const online=connected(),idle=stopped()&&!busy&&!stopPending&&!finalizingTake;
  const track=selectedAutoGainTrack(),channel=activeGainChannel();
  const activeTrack=channel&&session.tracks.byId(channel.channelUid.value);
  const service=online&&gainServiceReady?luna.autoGain:undefined;
  const other=service?.channels.items.some(c=>c.sessionUid.value!==session.uid||c.channelUid.value!==track?.id);
  const support=track?.trackType.value==='audio'&&track.supportsAutoGain.value===true;
  const status=service?.status.value;
  const available=!!service;
  $('open-auto-gain').disabled=!online;
  $('open-auto-gain').textContent=autoGainRunning()?'Auto Gain · Active':'Auto Gain';
  $('auto-gain-track').textContent=activeTrack?'Auto Gain · '+activeTrack.name.value:track?'Selected · '+track.name.value:'Select one audio track using its checkbox.';
  $('auto-gain-duration').disabled=!idle||!available||!!channel||!!other;
  $('auto-gain-start').disabled=!idle||!available||!support||!!channel||!!other;
  $('auto-gain-stop').disabled=!online||busy||stopPending||!channel;
  const countdown=service?.countDown.value;
  const statusText=service?.statusStr.value||status?.replaceAll('_',' ');
  let detail=!available?'Auto Gain is unavailable in this LUNA setup.':
    channel?[statusText,Number.isFinite(countdown)&&countdown>0?countdown+' s':null,service.info.value].filter(Boolean).join(' · '):
    other?'Auto Gain is already in use.':!support?'Select an audio track routed to a supported preamp.':'Ready. Play or sing at performance level when listening begins.';
  $('auto-gain-status').textContent=detail;
  $('auto-gain-status').classList.toggle('auto-gain-active',autoGainRunning());
}
async function bindArmMode(s,ticket){
  try{
    const client=luna;
    // Watch the exact transport node alongside the typed GUI ARM property.
    // Both use the same SDK store, and engine changes are live as well.
    const node=new Luna.Node(client,'/gui/transport');
    const guiWatch=node.watch(),engineWatch=client.activeAudioEngine.watch();
    sessionOff.push(guiWatch.release,engineWatch.release,()=>node.dispose());
    await Promise.all([guiWatch.ready,engineWatch.ready]);
    if(ticket!==generation||s!==session)return;
    armModeNode=node;armModeReady=true;
    for(const prop of [client.gui.armMode,client.activeAudioEngine.engineType,client.activeAudioEngine.enabled])sessionOff.push(prop.onChange(renderTransport));
    renderTransport();
  }catch(error){if(ticket===generation){armModeReady=false;console.warn('ARM mode:',error);renderTransport();}}
}
$('arm-mode').addEventListener('click',()=>{
  const client=luna,node=armModeNode;
  if(!node||!armModeReady)return;
  const enabled=client.gui.armMode.value!==true;
  void action((s,mayContinue)=>RemoteLogic.setArmMode(s,client,node,enabled,Luna.settle,mayContinue),enabled?'Enable ARM':'Disable ARM');
});
async function bindAutoGain(s,ticket){
  try{
    if(!await luna.autoGain.available()||ticket!==generation||s!==session)return;
    const service=luna.autoGain,watch=service.watch();
    sessionOff.push(watch.release);
    await watch.ready;await service.channels.load();await service.channels.membersReady();
    if(ticket!==generation||s!==session)return;
    gainServiceReady=true;
    for(const prop of [service.status,service.statusStr,service.info,service.countDown])sessionOff.push(prop.onChange(renderTransport));
    sessionOff.push(service.channels.onChange(renderTransport));
    renderTransport();
  }catch(error){if(ticket===generation){gainServiceReady=false;console.warn('Auto Gain:',error);renderTransport();}}
}
$('open-auto-gain').addEventListener('click',()=>{
  $('auto-gain-panel').hidden=!$('auto-gain-panel').hidden;
  $('open-auto-gain').setAttribute('aria-expanded',String(!$('auto-gain-panel').hidden));
  renderAutoGain();
});
$('auto-gain-start').addEventListener('click',()=>{
  const track=selectedAutoGainTrack(),duration=Number($('auto-gain-duration').value);
  if(track)void action(s=>RemoteLogic.startAutoGain(s,luna.autoGain,track.id,duration,Luna.settle),'Start Auto Gain');
});
$('auto-gain-stop').addEventListener('click',()=>{
  const channel=activeGainChannel();
  if(channel)void action(s=>RemoteLogic.stopAutoGain(s,luna.autoGain,channel.channelUid.value,Luna.settle),'Stop Auto Gain');
});
function renderTakeManager(){
  const online=connected(),idle=stopped()&&!busy&&!stopPending&&!finalizingTake;
  const tracks=online?RemoteLogic.recordTracks(session):[];
  const trackSelect=$('take-track'),takeSelect=$('take-version');
  const trackKey=JSON.stringify(tracks.map(t=>[t.id,t.name.value]));
  if(trackSelect.dataset.key!==trackKey){
    const previous=trackSelect.value;
    trackSelect.dataset.key=trackKey;trackSelect.replaceChildren(new Option('Choose track',''));
    for(const track of tracks)trackSelect.append(new Option(track.name.value||track.id,track.id));
    const preferred=tracks.some(t=>t.id===previous)?previous:session?.context.lastSelectedTrack.value;
    trackSelect.value=tracks.some(t=>t.id===preferred)?preferred:'';
  }
  compView.trackChanged();
  const track=online?session.tracks.byId(trackSelect.value):undefined;
  const takes=track?RemoteLogic.playlistsFor(session,track):[];
  const active=track?.playlistUid.value;
  const takeKey=JSON.stringify([track?.id,active,takes.map(p=>[p.id,p.name.value,p.version.value,takeMetadataStore?.value(p.id,'rating').value])]);
  if(takeSelect.dataset.key!==takeKey){
    const previous=takeSelect.value;
    takeSelect.dataset.key=takeKey;
    takeSelect.replaceChildren(new Option('Choose take',''));
    for(const take of takes){
      const rating=takeMetadataStore?.value(take.id,'rating').value;
      const name=take.name.value||'V'+(take.version.value??'');
      takeSelect.append(new Option(name+(take.id===active?' (active)':'')+(Number.isInteger(rating)&&rating>0?' · '+ '★'.repeat(Math.min(5,rating)):''),take.id));
    }
    const chosen=takes.some(p=>p.id===previous)?previous:active;
    takeSelect.value=takes.some(p=>p.id===chosen)?chosen:'';
  }
  const playlist=takes.find(p=>p.id===takeSelect.value);
  trackSelect.disabled=!online||busy||stopPending||!tracks.length;
  takeSelect.disabled=!online||busy||stopPending||!takes.length;
  $('take-recall').disabled=!idle||!playlist||playlist.id===active;
  $('take-audition').disabled=!idle||!playlist;
  const renameKey=playlist?playlist.id+':'+playlist.name.value:'';
  if($('take-rename-name').dataset.key!==renameKey){
    $('take-rename-name').dataset.key=renameKey;
    $('take-rename-name').value=playlist?.name.value??'';
  }
  const allowRename=idle&&!!playlist&&track?.frozen.value!==true&&track?.enabled.value!==false&&playlist.frozen.value!==true;
  $('take-rename-name').disabled=!allowRename;
  $('take-rename').disabled=!allowRename;
  const allowNotes=idle&&!!playlist&&!!takeMetadataStore;
  for(const control of $('take-notes-form').elements)control.disabled=!allowNotes;
  const id=playlist?.id||'';
  if(takeEditorId!==id){
    takeMetadataOff.splice(0).forEach(off=>off());takeEditorId=id;takeDraftDirty=false;
    if(id&&takeMetadataStore){
      for(const field of ['rating','notes'])takeMetadataOff.push(takeMetadataStore.value(id,field).onChange(renderTakeManager));
    }
  }
  if(!takeDraftDirty){
    const rating=id?takeMetadataStore?.value(id,'rating').value:0;
    const notes=id?takeMetadataStore?.value(id,'notes').value:'';
    $('take-rating').value=Number.isInteger(rating)&&rating>=0&&rating<=5?String(rating):'0';
    $('take-notes').value=typeof notes==='string'?notes:'';
  }
  $('take-manager-status').textContent=takeDraftDirty?'Unsaved rating or notes. Tap Save Rating & Notes.':takeMetadataStore?'Ratings and notes are stored in the LUNA session.':'Take notes unavailable until session storage loads.';
}
async function bindTakeMetadata(s,ticket){
  try{
    const store=RemoteLogic.takeStore(s);await store.load();
    if(ticket!==generation||s!==session)return;
    takeMetadataStore=store;takeEditorId='';
    sessionOff.push(store.records.onChange(renderTakeManager));
    renderTakeManager();
  }catch(error){if(ticket===generation){console.warn('Take notes:',error);renderTakeManager();}}
}
$('take-track').addEventListener('change',renderTakeManager);
$('take-version').addEventListener('change',renderTakeManager);
$('take-rating').addEventListener('change',()=>{takeDraftDirty=true;renderTakeManager();});
$('take-notes').addEventListener('input',()=>{takeDraftDirty=true;renderTakeManager();});
$('take-recall').addEventListener('click',()=>{
  const trackId=$('take-track').value,playlistId=$('take-version').value;
  void action(s=>RemoteLogic.recallPlaylist(s,trackId,playlistId),'Recall take');
});
$('take-audition').addEventListener('click',()=>{
  const trackId=$('take-track').value,playlistId=$('take-version').value;
  void action((s,mayPlay)=>RemoteLogic.auditionPlaylist(s,trackId,playlistId,mayPlay),'Audition take');
});
$('take-rename-form').addEventListener('submit',event=>{
  event.preventDefault();
  const id=$('take-version').value,name=$('take-rename-name').value;
  void action(s=>RemoteLogic.renamePlaylist(s,id,name),'Rename Playlist');
});
$('take-notes-form').addEventListener('submit',event=>{
  event.preventDefault();
  const id=$('take-version').value,rating=Number($('take-rating').value),notes=$('take-notes').value;
  void action(async s=>{
    await RemoteLogic.saveTakeNotes(s,id,rating,notes);
    if(session===s&&takeEditorId===id)takeDraftDirty=false;
  },'Save take notes');
});
$('take-length').addEventListener('change',renderTransport);
$('track-search').addEventListener('input',()=>rows.forEach(renderRow));
$('armed-only').addEventListener('change',()=>rows.forEach(renderRow));
function renderPunchControls(){
  const online=connected(),idle=stopped()&&!busy&&!stopPending&&!finalizingTake;
  const markers=online?sortedMarkers():[];
  for(const id of ['punch-in','punch-out']){
    const select=$(id),previous=select.value;
    const key=JSON.stringify(markers.map(m=>[m.id,m.name.value,m.location.value]));
    if(select.dataset.key!==key){
      select.dataset.key=key;
      select.replaceChildren(new Option(id==='punch-in'?'Choose In marker':'Choose Out marker',''));
      for(const marker of markers)select.append(new Option(`${marker.name.value||'Marker'} · ${readableTick(session,marker.location.value)}`,marker.id));
      select.value=markers.some(m=>m.id===previous)?previous:'';
    }
    select.disabled=!online||busy||stopPending;
  }
  let range,error;
  if(online&&$('punch-in').value&&$('punch-out').value){
    try{range=RemoteLogic.markerRange(session,$('punch-in').value,$('punch-out').value);}
    catch(e){error=e.message;}
  }
  performanceView.schedule();
  const summary=$('punch-summary');
  summary.textContent=range?`${readableTick(session,range.start)} → ${readableTick(session,range.end)}`:error||'Choose two markers.';
  summary.classList.toggle('invalid',!!error);
  $('set-punch-range').disabled=!idle||!range;
  const problem=online?RemoteLogic.problems(session):'';
  $('record-punch').disabled=!idle||!range||!!problem||autoGainRunning();
  $('record-punch').title=problem||'Record one native punch pass, with Loop off';
  $('record-loop-punch').disabled=!idle||!range||!!problem||autoGainRunning();
  $('record-loop-punch').title=problem||'Record repeated native takes between the markers';
}
for(const id of ['punch-in','punch-out'])$(id).addEventListener('change',renderPunchControls);
$('set-punch-range').addEventListener('click',()=>{
  const from=$('punch-in').value,to=$('punch-out').value;
  void action((s,mayContinue)=>RemoteLogic.setPunchRange(s,from,to,mayContinue),'Set punch range');
});
for(const [id,looping] of [['record-punch',false],['record-loop-punch',true]]){
  $(id).addEventListener('click',()=>{
    const from=$('punch-in').value,to=$('punch-out').value;
    recordAction(looping?'Loop Record':'Punch Record',(s,mayStart,beforeRecord)=>RemoteLogic.recordPunch(s,from,to,mayStart,looping,beforeRecord));
  });
}
function renderMarkerForm(){
  const usable=connected()&&!busy&&!stopPending;
  $('mark').disabled=!usable;
  $('marker-name').disabled=!usable;
  $('add-marker').disabled=!usable||!$('marker-name').value.trim();
  const marker=connected()&&editingMarkerId?session.markers.byId(editingMarkerId):undefined;
  $('marker-editor').hidden=!marker;
  $('edit-marker-name').disabled=!usable;
  $('edit-marker-color').disabled=!usable;
  $('save-marker').disabled=!usable||!marker||!$('edit-marker-name').value.trim();
  $('cancel-marker').disabled=!usable;
  if(marker)$('edit-marker-position').textContent=readableTick(session,marker.location.value);
}
function openMarkerEditor(marker){
  editingMarkerId=marker.id;
  $('edit-marker-name').value=marker.name.value||'Marker';
  const select=$('edit-marker-color');
  select.replaceChildren(new Option('Keep color',''));
  for(const color of markerColors)select.append(new Option(color.label,String(color.value)));
  const current=marker.color.value>>>0;
  select.value=markerColors.some(c=>c.value===current)?String(current):'';
  tab(false);renderMarkerForm();
  // Bring the editor into view without raising the phone keyboard.
  $('marker-editor').scrollIntoView({block:'nearest',behavior:'auto'});
}
$('mark').addEventListener('click',()=>{
  if(!connected()||busy||stopPending)return;
  const tick=RemoteLogic.markerTick(session);
  void action(async s=>{
    const marker=await RemoteLogic.quickMarker(s,tick);
    if(session===s)openMarkerEditor(marker);
  },'Drop marker');
});
$('marker-name').addEventListener('input',renderMarkerForm);
$('marker-form').addEventListener('submit',event=>{
  event.preventDefault();
  if(!connected()||busy||stopPending)return;
  const name=$('marker-name').value,tick=RemoteLogic.markerTick(session);
  void action(async s=>{
    const marker=await RemoteLogic.createMarker(s,tick,name);
    if(session===s){
      if($('marker-name').value===name)$('marker-name').value='';
      openMarkerEditor(marker);
    }
  },'Add marker');
});
$('edit-marker-name').addEventListener('input',renderMarkerForm);
$('marker-editor').addEventListener('submit',event=>{
  event.preventDefault();
  const id=editingMarkerId,name=$('edit-marker-name').value,value=$('edit-marker-color').value;
  if(!id)return;
  void action(async s=>{
    await RemoteLogic.editMarker(s,id,name,value===''?null:Number(value));
    if(session===s&&editingMarkerId===id){editingMarkerId=null;renderMarkerForm();}
  },'Save marker');
});
$('cancel-marker').addEventListener('click',()=>{editingMarkerId=null;renderMarkerForm();});
function sortedMarkers(){return (session?.markers.items??[]).filter(m=>Number.isFinite(m.location.value)).sort((a,b)=>a.location.value-b.location.value);}
function buildMarkers(){
  markerOff.splice(0).forEach(off=>off());$('marker-list').replaceChildren();
  if(!connected())return;
  const markers=sortedMarkers(),search=$('marker-search').value.toLowerCase();
  for(const m of markers){
    const item=element('div','marker-item');
    const button=element('button','marker-row'),name=element('span','marker-name',m.name.value||'Marker'),loc=element('span','marker-loc',readableTick(session,m.location.value)),chip=element('span','marker-chip');
    if(Number.isFinite(m.color.value))chip.style.backgroundColor='#'+((m.color.value>>>0)&0xffffff).toString(16).padStart(6,'0');
    chip.setAttribute('aria-hidden','true');
    button.append(chip,name,loc);
    item.hidden=!name.textContent.toLowerCase().includes(search);
    button.disabled=!stopped()||busy||stopPending;
    button.addEventListener('click',()=>void action(s=>RemoteLogic.locate(s,m.location.value),'Locate marker'));
    const edit=element('button','marker-edit','Edit');
    edit.setAttribute('aria-label','Edit marker '+name.textContent);
    edit.disabled=busy||stopPending;
    edit.addEventListener('click',()=>openMarkerEditor(m));
    item.append(button,edit);$('marker-list').append(item);
  }
  for(const m of session.markers.items)for(const prop of [m.name,m.location,m.color])markerOff.push(prop.onChange(buildMarkers));
  if(!markers.length)$('marker-list').append(element('p','empty','No session markers.'));
  renderPunchControls();
}
$('marker-search').addEventListener('input',buildMarkers);
for(const [id,direction] of [['prev-marker',-1],['next-marker',1]])bindButton(id,async s=>{
  const tick=s.transport.tick;
  const markers=sortedMarkers();
  const mark=direction<0?markers.filter(m=>m.location.value<tick).at(-1):markers.find(m=>m.location.value>tick);
  if(!mark)throw Error('No '+(direction<0?'previous':'next')+' marker.');
  await RemoteLogic.locate(s,mark.location.value);
},'Locate marker');
function tab(view){
  document.body.dataset.view=view;
  trackFocus.setView(view);
  if(view!=='mixer')mixer.deactivate();
  if(view!=='cues')cues.deactivate();
  if(view!=='timeline')timelineView.deactivate();
  for(const name of ['tracks','markers','takes','mixer','cues','timeline']){
    $(name+'-panel').hidden=name!==view;pressed($(name+'-tab'),name===view);
  }
  if(view==='tracks')rows.forEach(drawMeter);
  if(view==='mixer'&&connected()&&!counterExpanded&&!performanceView.open)mixer.activate(session,luna);
  if(view==='cues'&&connected()&&!counterExpanded&&!performanceView.open)cues.activate(session);
  if(view==='timeline'&&connected()&&!counterExpanded&&!performanceView.open)timelineView.activate(session,luna);
  if(view==='takes'){
    if(!$('take-track').value&&session?.context.lastSelectedTrack.value)$('take-track').value=session.context.lastSelectedTrack.value;
    renderTakeManager();
  }
}
for(const name of ['tracks','markers','takes','mixer','cues','timeline'])$(name+'-tab').addEventListener('click',()=>tab(name));
function applyColor(value){
  if(!Object.prototype.hasOwnProperty.call(palette,value))value='amber';
  $('counter-color').value=value;document.documentElement.style.setProperty('--counter-color',palette[value]);
}
try{applyColor(localStorage.getItem('luna-remote.color'));}catch{applyColor('amber');}
$('counter-color').addEventListener('change',()=>{const value=$('counter-color').value;applyColor(value);try{localStorage.setItem('luna-remote.color',value);}catch{}});
function clearSession(){
  compView.clear();studio.clear();performanceView.clear();profileSetup.clear();trackFocus.clear();mixer.deactivate(true);cues.deactivate(true);timelineView.deactivate(true);closeCounterLocation();
  [sessionOff,rowOff,markerOff,playlistOff,takeMetadataOff].forEach(list=>list.splice(0).forEach(off=>off()));
  armModeNode=null;armModeReady=false;gainServiceReady=false;takeMetadataStore=null;takeEditorId='';takeDraftDirty=false;$('bookmark-form').hidden=true;$('bookmark-name').value='';$('bookmark-notes').value='';$('new-track-form').hidden=true;$('new-track-name').value='';$('auto-gain-panel').hidden=true;$('open-auto-gain').setAttribute('aria-expanded','false');$('take-track').value='';$('take-version').value='';
  session=null;editingMarkerId=null;pendingCapture=null;lastRecording=null;lastTake=[];finalizingTake=false;$('jump-location').value='';busy=false;stopPending=false;stopRequested=true;pendingAction=undefined;inputs=[];++inputsGeneration;rows.clear();$('track-list').replaceChildren();$('marker-list').replaceChildren();$('marker-name').value='';$('punch-in').value='';$('punch-out').value='';
  for(const [prefix] of rollSettings)closeRollEditor(prefix);
  renderCounter();renderTransport();
}
async function bindSession(){
  const ticket=++generation;clearSession();
  if(luna.status.value!=='connected'){ void subdivision.clear();void clipTrace.clear();$('session-name').textContent='Connection lost';say('Waiting for LUNA…');return; }
  const next=luna.sessions.current();
  if(!next){void subdivision.clear();void clipTrace.clear();$('session-name').textContent='Open a LUNA session';return;}
  $('session-name').textContent='Loading session…';
  try{
    await next.ready();if(disposed||ticket!==generation)return;
    session=next;$('session-name').textContent=next.name.value||'LUNA session';say();
    trackFocus.bind(next,luna);
    profileSetup.bind(next,luna);
    performanceView.bind(next);
    studio.bind(next,luna);
    compView.bind(next);
    void subdivision.bind(next,luna);
    void clipTrace.bind(next,luna);
    const t=next.transport;
    let recordingWasActive=t.recordEnabled.value===true;
    const refreshTakesAfterRecording=()=>{
      if(t.recordEnabled.value===true)recordingWasActive=true;
      if(!recordingWasActive||t.recordEnabled.value!==false||t.playing.value!==false)return;
      recordingWasActive=false;
      const plan=pendingCapture;pendingCapture=null;
      if(plan){void finalizeCapture(next,ticket,plan);return;}
      lastRecording=null;lastTake=[];
      // Reload after finalization; later take announcements are also live.
      void (async()=>{
        await next.playlists.reload();
        await next.playlists.membersReady();
        if(ticket===generation&&session===next)watchPlaylists();
      })().catch(error=>console.warn('Playlist refresh:',error));
    };
    sessionOff.push(t.recordEnabled.onChange(refreshTakesAfterRecording),t.playing.onChange(refreshTakesAfterRecording));
    sessionOff.push(next.canUndo.onChange(renderTransport),next.canRedo.onChange(renderTransport));
    sessionOff.push(next.name.onChange(()=>{$('session-name').textContent=next.name.value||'LUNA session';}));
    for(const prop of [t.location,t.tempo,t.timeSignature])sessionOff.push(prop.onChange(renderCounter));
    for(const prop of [t.playing,t.recordEnabled,t.punchedIn,t.countingIn,t.playStart,t.loopStart,t.loopStop,...Object.values(controls).map(k=>t[k]),t.preRoll,t.postRoll])
      sessionOff.push(prop.onChange(()=>{renderTransport();renderCounter();}));
    sessionOff.push(next.tracks.onChange(buildRows),next.markers.onChange(buildMarkers),next.playlists.onChange(watchPlaylists),
      next.context.selectionTracks.onChange(renderTransport),next.context.lastSelectedTrack.onChange(renderTransport));
    buildRows();buildMarkers();watchPlaylists();renderCounter();renderTransport();void loadInputs();void bindAutoGain(next,ticket);void bindArmMode(next,ticket);void bindTakeMetadata(next,ticket);
  }catch(error){if(ticket===generation){clearSession();void subdivision.clear();void clipTrace.clear();say(error.message,true);$('session-name').textContent='Session unavailable';}}
}
async function connect(){
  renderCounter();renderTransport();
  while(!disposed){
    try{luna=await Luna.connect();break;}
    catch(error){$('session-name').textContent='Waiting for LUNA…';say(error.message,true);await new Promise(r=>setTimeout(r,1500));}
  }
  if(disposed){await luna?.close();return;}
  await luna.sessions.ready();
  if(disposed)return;
  globalOff.push(luna.sessions.onChange(bindSession),luna.sessions.focused.onChange(bindSession),luna.status.onChange(bindSession));
  await bindSession();
}
window.addEventListener('pagehide',()=>{disposed=true;++generation;clearSession();globalOff.splice(0).forEach(off=>off());const client=luna;void Promise.allSettled([subdivision.clear(),clipTrace.clear()]).finally(()=>client?.close());});
window.addEventListener('pageshow',event=>{if(event.persisted&&disposed){disposed=false;void connect();}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&connected()){renderCounter();renderTransport();rows.forEach(drawMeter);profileSetup.refreshIfOpen();}});
connect().catch(error=>say(error.message,true));
