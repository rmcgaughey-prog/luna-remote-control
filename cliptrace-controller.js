// One desktop owner watches LUNA's live meters for the paired devices. Its log
// is separate from the standalone ClipTrace log so neither can overwrite the other.
const RemoteClipTraceController = (() => {
  const context='com.rmcg.luna_remote.cliptrace';
  const bridge=`${context}.bridge`;
  const loadOptions={levels:2,commands:false,flatvalue:true};
  const key=row=>JSON.stringify([row.sourceKey,row.stream,row.tick]);
  const availableRows=value=>Array.isArray(value)?value.filter(row=>row?.kind==='live'&&typeof row.sourceKey==='string'&&Number.isSafeInteger(row.tick)&&Number.isFinite(row.seconds)&&['open','ignored'].includes(row.state)):[];
  const channelFor=(session,row)=>row.channelUid&&(session.tracks.byId(row.channelUid)||session.buses.byId(row.channelUid)||(session.master?.id===row.channelUid?session.master:undefined));
  const transportSafe=t=>t.playing.value===false&&!t.recordEnabled.value&&!t.punchedIn.value&&!t.countingIn.value;

  class Owner {
    constructor(luna,session,changed,report) {
      this.luna=luna;this.session=session;this.changed=changed;this.report=report;
      this.queue=Promise.resolve();this.writes=Promise.resolve();this.serial=0;this.revision=0;
      this.summary=null;this.notice='';this.closed=false;
      this.store=session.storage.context(context);this.field=this.store.value('log','findings');
      this.audition=new OLLogic.Audition(session,()=>this.finishAudition(),error=>this.error(error));
      this.recheck=new OLLogic.PlaybackRecheck(row=>this.verified(row));
    }
    async start() {
      await this.store.reload(loadOptions);
      if(this.field.value===undefined)await this.store.add('log','findings',[]);
      this.list=new OLLogic.FindingList(availableRows(this.field.value));
      this.recheck.watch(this.list.rows);
      const t=this.session.transport;
      // A native Stop or the main transport Stop can end an owned audition.
      this.stopOff=t.playing.onChange(()=>{if(t.playing.value===false&&this.audition.active?.release)void this.audition.stop({stopPlayback:false}).then(()=>this.changed(),e=>this.error(e));});
      this.changed();
    }
    state() {
      const rows=this.list?.rows??[];
      return {monitoring:!!this.scan,starting:this.starting===true,open:rows.filter(r=>r.state==='open').length,
        ignored:rows.filter(r=>r.state==='ignored').length,summary:this.summary,notice:this.notice,
        revision:this.revision,audition:this.audition.active?{loop:this.audition.active.loop}:null};
    }
    error(error) {
      if(this.closed)return;
      this.notice=error.message??String(error);this.report(error);this.changed();
    }
    persist(immediate=false) {
      this.recheck.watch(this.list.rows);
      // Coalesce simultaneous meter trips into one durable update.
      this.pending=true;clearTimeout(this.saveTimer);
      if(immediate)return this.flush();
      this.saveTimer=setTimeout(()=>{void this.flush().catch(error=>this.error(error));},250);
    }
    flush() {
      clearTimeout(this.saveTimer);
      if(!this.pending||this.session.disposed)return this.writes;
      this.pending=false;
      const rows=this.list.remember();
      const next=this.writes.then(async()=>{
        if(this.session.disposed)return;
        await this.field.set(rows);
        this.revision++;this.changed();
      });
      this.writes=next.catch(()=>{});
      return next;
    }
    createScan(sourceKey) {
      const token=++this.serial,id=pass=>`${token}:${pass}`;
      const active=()=>this.scan===scan||this.auditionScan===scan;
      const scan=new OLMeters.MeterScan(this.luna,this.session,(event,source)=>{
        if(this.scan!==source)return;
        if(this.list.add(event,id(source.pass))){this.persist();this.changed();}
      },{
        sourceKey,
        watches:key=>active()&&(this.recheck.audition?.row.sourceKey===key||this.scan===scan&&this.recheck.meters.has(key)),
        position:(pass,time)=>{if(this.scan===scan)this.recheck.position(id(pass),time);},
        reading:(meter,pass,time,levels)=>{
          if(!active())return;
          const check=this.recheck.audition;
          if(check&&this.audition.active)check.read(meter,time,levels);
          if(this.scan===scan)this.recheck.reading(meter,id(pass),time,levels);
        },
        unavailable:key=>{if(active())this.recheck.unavailable(key);},
        summary:summary=>{if(this.scan!==scan)return;this.summary=summary;this.changed();},
        error:error=>{if(active())this.error(error);},
      });
      return scan;
    }
    async startMonitoring() {
      if(this.scan)return;
      this.starting=true;this.notice='Discovering playback meters…';this.changed();
      const scan=this.scan=this.createScan();
      try {
        await scan.start();
        this.notice=this.summary?.active?'Monitoring · play through the session.':'No active playback meters are exposed for this session.';
      } catch(error) {this.pauseMonitoring();throw error;}
      finally {this.starting=false;this.changed();}
    }
    pauseMonitoring() {
      this.scan?.stop();this.scan=null;this.starting=false;this.recheck.attempts.clear();
      this.notice='Monitoring paused.';this.changed();
    }
    verified(row) {
      this.list.removeOpen(item=>item===row);this.persist();
      this.notice=`Clipping event cleared · ${row.channelName}`;this.changed();
    }
    finishAudition() {
      this.auditionScan?.stop();this.auditionScan=null;this.recheck.audition=null;
      this.changed();
    }
    async auditionFinding(row,preRoll,postRoll,loop) {
      const check=row.state==='open'?new OLLogic.AuditionCheck(row):null;
      this.notice='';this.recheck.audition=check;this.recheck.attempts.delete(row);
      const rearm=check&&channelFor(this.session,row)?async()=>{
        try{await this.luna.raw.post('/clear_clips',{channel_uid:row.channelUid,reset:false});}
        catch{/* If the meter stays latched, keep the finding until it can be checked. */}
      }:undefined;
      const onPass=check?(complete)=>{
        if(complete&&check.sampled&&!check.clipped){this.verified(row);return true;}
        this.notice=check.clipped?`Meter still reports clipping · ${row.channelName}`:
          `Couldn’t verify a clean pass · ${row.channelName}`;
        check.reset();this.changed();
        return false;
      }:undefined;
      try{
        if(check&&!this.scan){
          const scan=this.auditionScan=this.createScan(row.sourceKey);
          await scan.start();
        }
        await this.audition.start(row,{preRoll,postRoll,loop,rearm,onPass});
      }catch(error){this.finishAudition();throw error;}
    }
    finding(id) {
      const row=this.list.rows.find(r=>key(r)===id);
      if(!row)throw Error('This finding changed or cleared. Select a current finding.');
      return row;
    }
    invoke(method,args=[]) {
      const next=this.queue.then(async()=>{
        if(this.closed||this.session.disposed)throw Error('The ClipTrace session is closed.');
        const t=this.session.transport;
        switch(method){
          case 'monitor':
            if(this.audition.active||this.audition.stopping)throw Error('Stop the audition before changing monitoring.');
            if(args[0]===true)await this.startMonitoring();
            else {this.pauseMonitoring();await this.flush();}
            break;
          case 'locate':
            if(!transportSafe(t)||this.audition.active)throw Error('Stop transport and exit Record before locating a finding.');
            await OLLogic.locate(this.session,this.finding(args[0]));break;
          case 'audition': {
            if(!transportSafe(t)||this.audition.active||this.audition.stopping)throw Error('Stop transport and exit Record before auditioning.');
            const row=this.finding(args[0]),[preRoll,postRoll]=args.slice(1,3);
            if(![preRoll,postRoll].every(n=>Number.isFinite(n)&&n>=0&&n<=30))throw Error('Choose pre-roll and post-roll from 0 to 30 seconds.');
            await this.auditionFinding(row,preRoll,postRoll,args[3]===true);break;
          }
          case 'stop':await this.audition.stop();break;
          case 'ignore': {
            const row=this.finding(args[0]);
            if(this.audition.active?.rowId===row.id)await this.audition.stop();
            this.list.setState(row,args[1]===true?'ignored':'open');await this.persist(true);break;
          }
          default:throw Error('Unsupported ClipTrace action.');
        }
        this.changed();
      });
      this.queue=next.catch(()=>{});return next;
    }
    async close() {
      this.closed=true;this.scan?.stop();this.scan=null;this.auditionScan?.stop();this.auditionScan=null;this.stopOff?.();
      await this.queue;
      if(!this.session.disposed)try{await this.audition.stop();}finally{await this.flush();}
      else clearTimeout(this.saveTimer);
    }
  }
  return {Owner,context,bridge,key,availableRows,channelFor,loadOptions};
})();
globalThis.RemoteClipTraceController=RemoteClipTraceController;
