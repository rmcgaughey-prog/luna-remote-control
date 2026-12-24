// Shared click ownership: a desktop Remote Control instance owns the controller.
// If Subdivision Click is installed, that instance remains the sole Shape owner.
const RemoteSubdivisionController = (() => {
  const id = 'com.rmcg.luna_remote';
  const standaloneId = 'com.rmcg.subdivision-click';
  const context = `${id}.subdivision`;
  const methods = ['initialize', 'setClick', 'setMode', 'setRate', 'setPalette', 'setVoiceSound', 'setRoleMuted', 'setRoleLevel', 'selectMixdownRange'];
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const token = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('');
  const stopped = session => {
    const t = session.transport;
    return t.playing.value === false && t.recordEnabled.value !== true && t.countingIn.value !== true && t.punchedIn.value !== true;
  };
  const snapshot = state => {
    if (!state) return null;
    const {parts, ...rest} = state;
    return {...rest, parts: parts?.map(part => ({volume: {display: {value: part.volume.display.value}, normalized: {value: part.volume.normalized.value}}}))};
  };
  const refresh = store => store.reload({levels: 2, commands: false, flatvalue: true});

  class DesktopOwner {
    constructor(luna, session, changed, report) {
      this.luna=luna; this.session=session; this.changed=changed; this.report=report;
      this.queue=Promise.resolve(); this.closed=false; this.model=null; this.standalone=false;
    }
    serialize(fn) {
      const result=this.queue.then(fn); this.queue=result.catch(()=>{}); return result;
    }
    async start() {
      const click=this.session.clickTrack;
      if (!click) throw Error('LUNA’s click track is unavailable.');
      await click.loadStrip();
      this.registry=this.luna.gui.addOns.watch();
      await this.registry.ready;
      if (this.closed) { this.registry.release(); return; }
      this.standalone=!!this.luna.gui.addOns.byId(standaloneId);
      this.registryOff=this.luna.gui.addOns.onChange(()=>{
        void this.serialize(async()=>{
          if (this.closed) return;
          const installed=!!this.luna.gui.addOns.byId(standaloneId);
          if(installed===this.standalone)return;
          await this.model?.close(); this.model=null; this.standalone=installed; this.changed();
        }).catch(this.report);
      });
      this.changed();
    }
    state() {
      const model=this.model?.state();
      if (model) return {...model, initialized:true, owner:this.standalone?'Standalone Subdivision Click':'Remote Control'};
      const t=this.session.transport, click=this.session.clickTrack, recording=t.recordEnabled.value===true||t.punchedIn.value===true;
      return {mode:'luna',rate:'1/16',palette:'Studio Claves',basePalette:'Studio Claves',sounds:ShapeClick.palettes['Studio Claves'].map(([sound,,note])=>`${sound}:${note}`),
        mutedRoles:[false,false,false,false],nativeMuted:click?.mute.real.value,playing:t.playing.value,countingIn:t.countingIn.value,record:recording,
        clickForTransport:(recording?t.clickDuringRecord.value:t.clickDuringPlay.value)===true,initialized:false,
        owner:this.standalone?'Standalone Subdivision Click':'Remote Control'};
    }
    async ensure() {
      if(this.closed||this.session.disposed)throw Error('Click controller is closed.');
      if(this.model?.state())return this.model;
      if(this.model){await this.model.close();this.model=null;}
      // Recheck the installed registry immediately before claiming Shape ownership.
      await this.luna.gui.addOns.reload({levels:2,commands:false,flatvalue:true});
      this.standalone=!!this.luna.gui.addOns.byId(standaloneId);
      if(this.standalone){
        try { this.model=await SubdivisionRemote.connect(this.luna,this.session,this.changed); }
        catch(error){throw Error(`Subdivision Click is installed but its desktop controller did not respond. Open or update Subdivision Click to 0.6.5 or later, then retry. ${error.message}`);}
      }else{
        if(!stopped(this.session))throw Error('Stop transport before preparing the subdivision controller.');
        this.model=await ShapeClick.connect(this.luna,this.session,this.changed,this.report);
        try{await this.model.ready;}catch(error){await this.model.close().catch(()=>{});this.model=null;throw error;}
      }
      if(this.closed){await this.model.close();this.model=null;throw Error('Click controller is closed.');}
      this.changed();return this.model;
    }
    invoke(method,args=[]) {
      return this.serialize(async()=>{
        if(this.closed||this.session.disposed)throw Error('Click controller is closed.');
        if(!methods.includes(method))throw Error('Unsupported click action.');
        if(method==='initialize'){
          // A standalone controller may already be active. Connecting is read-only;
          // embedded Shape is prepared only when the user explicitly changes it.
          if(this.standalone)await this.ensure();
          return;
        }
        if(['setMode','selectMixdownRange'].includes(method)&&!stopped(this.session))throw Error('Stop transport before changing the click source or mixdown range.');
        const model=await this.ensure();
        if(['setMode','selectMixdownRange'].includes(method)&&!stopped(this.session))throw Error('Stop transport before changing the click source or mixdown range.');
        await model[method](...args);this.changed();
      });
    }
    async close() {
      this.closed=true;this.registryOff?.();this.registry?.release();
      await this.serialize(async()=>{const model=this.model;this.model=null;await model?.close();});
    }
  }

  // Per-request records avoid competing phones/tablets overwriting a shared command slot.
  // Requests are tied to an instance token and removed after acknowledgement.
  async function serve(session, owner, report, namespace=context) {
    const store=session.storage.context(namespace);await refresh(store);
    const instance=token();
    await store.add('host','status',null);
    const status=store.value('host','status');
    let closed=false,writing=false,dirty=false,last='',scanning=false;
    const seen=new Set();
    async function publish() {
      if(closed||session.disposed)return;
      if(writing){dirty=true;return;}
      const data={instance,state:snapshot(owner.state())};const encoded=JSON.stringify(data);
      if(encoded===last)return;
      writing=true;
      try{await status.set(data);last=encoded;}
      finally{writing=false;if(dirty){dirty=false;void publish().catch(report);}}
    }
    async function scan() {
      if(closed||scanning||session.disposed)return;
      scanning=true;
      try {
        const records=(store.records.value??[]).filter(record=>record.startsWith('request-'));
        if(records.some(record=>!seen.has(record)))await refresh(store);
        for(const record of store.records.value??[]){
          if(!record.startsWith('request-')||seen.has(record))continue;
          const request=store.value(record,'request').value;
          if(!request)continue;
          if(request.instance!==instance||store.value(record,'reply').value){seen.add(record);continue;}
          seen.add(record);
          void (async()=>{
            let error=null;
            try {
              if(Date.now()-request.time>60000)throw Error('Desktop request expired. Try again.');
              if(request.method!=='ping')await owner.invoke(request.method,Array.isArray(request.args)?request.args:[]);
            }catch(failure){error=failure.message??String(failure);}
            if(!closed&&!session.disposed){
              await publish();
              if((store.records.value??[]).includes(record)){
                try { await store.value(record,'reply').set({error,state:snapshot(owner.state())}); }
                catch(failure) {
                  // The receiver can consume and remove its reply while the SDK is
                  // still waiting for the write to echo back to the desktop.
                  if(!['no_effect','uasrv.invalid_object','uasrv.invalid_property'].includes(failure.code))throw failure;
                  await refresh(store);
                  if((store.records.value??[]).includes(record))throw failure;
                }
              }
            }
          })().catch(report);
        }
        for(const record of seen)if(!(store.records.value??[]).includes(record))seen.delete(record);
      }finally{scanning=false;}
    }
    const off=store.records.onChange(()=>void scan().catch(report));
    const timer=setInterval(()=>{void publish().catch(report);void scan().catch(report);},500);
    await publish();
    return async()=>{
      closed=true;clearInterval(timer);off();
      if(!session.disposed){
        await refresh(store).catch(()=>{});
        if(status.value?.instance===instance)await status.set(null).catch(()=>{});
      }
    };
  }

  async function connect(luna,session,changed,namespace=context,feature='click') {
    const store=session.storage.context(namespace);await refresh(store);
    let closed=false,connected=false,instance=null,current=null,queue=Promise.resolve(),pending=0;
    const host=store.value('host','status');
    async function request(method,args=[],timeout=60000) {
      if(closed)throw Error(`Remote ${feature} panel is closed.`);
      await refresh(store);
      instance=host.value?.instance;
      if(!instance)throw Error(`Open LUNA Remote Control’s desktop window to run ${feature}.`);
      const record=`request-${token()}`;
      try {
        await store.add(record,'reply',null);
        await store.add(record,'request',{instance,method,args,time:Date.now()});
        const end=Date.now()+timeout;
        while(!closed&&Date.now()<end){
          await refresh(store);
          const reply=store.value(record,'reply').value;
          if(reply){
            current=reply.state; connected=true; changed();
            if(reply.error)throw Error(reply.error);
            return;
          }
          await delay(250);
        }
        connected=false;changed();throw Error(`Desktop ${feature} controller did not respond. Open LUNA Remote Control in LUNA and retry.`);
      }finally{if(!session.disposed)await store.remove(record).catch(()=>{});}
    }
    function send(method,args=[],timeout=60000){
      ++pending;
      const task=queue.then(()=>request(method,args,timeout));
      queue=task.catch(()=>{});
      return task.finally(()=>--pending);
    }
    try{await send('ping',[],1800);}
    catch{
      await luna.gui.showAddOn(id);
      const end=Date.now()+15000;
      let last;
      do{try{await send('ping',[],2000);last=null;break;}catch(error){last=error;await delay(300);}}while(Date.now()<end);
      if(last)throw last;
    }
    const off=host.onChange(()=>{
      if(host.value?.instance!==instance){connected=false;changed();return;}
      if(host.value?.state){current=host.value.state;changed();}
    });
    const timer=setInterval(()=>{
      if(closed||pending)return;
      void send('ping',[],3000).catch(()=>{connected=false;changed();});
    },5000);
    return {state:()=>connected?current:null,invoke:(method,args)=>send(method,args),close:async()=>{closed=true;clearInterval(timer);off();}};
  }
  return {DesktopOwner,serve,connect,stopped,standaloneId};
})();
globalThis.RemoteSubdivisionController=RemoteSubdivisionController;
