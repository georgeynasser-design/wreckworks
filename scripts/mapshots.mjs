// Pictures of the open world, for checking scenery. Used with a page driver:  node <driver> scripts/mapshots.mjs <page.html>
//   SPOTS="name:x,z,height above ground,look-at x,look-at z,look-at height above ground;..."  OUT=/folder/prefix-  TOD=day|dusk|night
export default async ({ev, shot, wait, log}) => {
  await wait(2500); await ev(`return (__ww.goScene('world'),1)`); await wait(5000);
  if (process.env.TOD) await ev(`return (()=>{const v=__ww.view;v.tod='${process.env.TOD}';v.applyTod&&v.applyTod();return 1})()`);
  await ev(`return (()=>{const r=World.render;World.render=v=>{const q=window.__spot;if(q){const c=v.camera,G=WorldGen,g=(x,z)=>Math.max(G.waterAt(x,z),G.h(x,z));c.position.set(q[0],g(q[0],q[1])+q[2],q[1]);c.up.set(0,1,0);c.lookAt(q[3],g(q[3],q[4])+(q[5]||0),q[4]);c.updateMatrixWorld()}r(v)};for(const e of document.querySelectorAll('#app>*'))if(e.tagName!=='CANVAS'&&!e.querySelector('canvas'))e.style.visibility='hidden';return 1})()`);
  for (const s of (process.env.SPOTS || '').split(';').filter(Boolean)) {
    const [name, v] = s.split(':'); await ev(`return (window.__spot=[${v}],1)`); await wait(7000);
    log(name, await ev(`return new Promise(r=>{const d=[];let l=performance.now(),t0=l;const f=()=>{const n=performance.now();d.push(n-l);l=n;if(n-t0<3000)requestAnimationFrame(f);else{d.sort((a,b)=>a-b);const S=UP.scenery.stats(),i=__ww.view.renderer.info.render;r(Math.round(d.length/3)+' fps, 1% '+d[Math.floor(d.length*.99)].toFixed(0)+' ms | draws '+i.calls+' tris '+i.triangles+' | cells '+S.cells+' left '+S.queue+' scenery tris '+S.tris+' worst step '+S.worst.toFixed(1)+' ms, solids '+S.solids+' in '+S.solidMs.toFixed(0)+' ms | '+S.inst)}};requestAnimationFrame(f)})`));
    await shot((process.env.OUT || '/tmp/map-') + name + '.png');
  }
};
