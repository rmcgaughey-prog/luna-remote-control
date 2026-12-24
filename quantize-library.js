// Native storage for groove maps. The tuple format also reads the standalone
// Quantize library JSON, without accessing another Add On's browser storage.
(() => {
  'use strict';
  const context = 'com.rmcg.quantize';
  const limit = 256;
  const model = value => {
    if (!value || (value.format && value.format !== Quantize.format) || (value.version !== undefined && value.version !== 1)) throw Error('Unsupported Quantize groove format.');
    return Quantize.groove(value);
  };
  function readImport(value) {
    const rows = Array.isArray(value) ? value : Array.isArray(value?.grooves) ? value.grooves : [value?.groove ?? value];
    if (!rows.length || rows.length > limit) throw Error('Import between 1 and 256 groove maps.');
    return rows.map(row => model(Array.isArray(row) && typeof row[0] === 'string' ? row[1] : row));
  }
  function library(luna) {
    const store = luna.storage.context(context);
    const read = async () => {
      const saved = await store.get('library');
      if (saved == null) return [];
      if (saved.version !== 1 || !Array.isArray(saved.grooves) || saved.grooves.length > limit) throw Error('The saved Quantize library could not be read.');
      const ids = new Set();
      return saved.grooves.map(entry => {
        if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string' || ids.has(entry[0])) throw Error('The saved Quantize library contains an invalid entry.');
        ids.add(entry[0]);
        return [entry[0],model(entry[1])];
      });
    };
    return {
      read,
      async add(grooves,valid) {
        const before = await read();
        const known = new Map(before.map(([id,groove])=>[JSON.stringify(groove),id]));
        const added = [];
        const selected = [];
        for (const value of grooves) {
          const groove = model(value), key = JSON.stringify(groove);
          if (!known.has(key)) {
            const id = crypto.randomUUID();
            known.set(key,id);
            added.push([id,groove]);
          }
          selected.push(known.get(key));
        }
        const next = [...before,...added];
        if (next.length > limit || JSON.stringify(next).length > 500000) throw Error('The groove library is full.');
        if (added.length) {
          if (JSON.stringify(await read()) !== JSON.stringify(before)) throw Error('The groove library changed on another device. Refresh and retry.');
          if (!valid()) throw Error('Saving grooves was cancelled.');
          await store.set('library',{version:1,grooves:next});
          if (JSON.stringify(await read()) !== JSON.stringify(next)) throw Error('LUNA did not confirm the groove library update. Refresh and check the saved grooves.');
        }
        return {entries:next,selected:selected[0],added:added.length};
      },
    };
  }
  Quantize.library = {open:library,readImport};
})();
