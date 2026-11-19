import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire, Module } from 'node:module';

const require=createRequire(import.meta.url),React=require('react'),{act,create}=require('react-test-renderer');
const root=new URL('../',import.meta.url).pathname;

async function component(){
 const bundle=await build({stdin:{contents:`export {default} from './src/app/GameGuide'`,resolveDir:root},bundle:true,platform:'node',format:'cjs',jsx:'automatic',write:false,plugins:[{name:'react',setup(b){b.onResolve({filter:/^react(?:\/jsx-runtime)?$/},a=>({path:require.resolve(a.path),external:true}));}}]});
 const m=new Module(root+'tests/game-guide-placement.cjs');m.paths=require.resolve.paths('react');m._compile(bundle.outputFiles[0].text,root+'tests/game-guide-placement.cjs');return m.exports.default;
}

test('game guide keeps a stable Surface-width card next to the highlighted element without observing its own panel',async()=>{
 const targetBox={top:360,left:350,width:100,height:40,right:450,bottom:400};
 const target={isConnected:true,getBoundingClientRect:()=>targetBox,scrollIntoView(){}};
 const observed=[];let callback;
 globalThis.document={querySelector:()=>target};
 globalThis.window={innerWidth:800,innerHeight:500,requestAnimationFrame:fn=>{fn();return 1;},cancelAnimationFrame(){},addEventListener(){},removeEventListener(){}};
 globalThis.ResizeObserver=class{constructor(fn){callback=fn;}observe(value){observed.push(value);}disconnect(){}};
 const GameGuide=await component();let renderer;
 try{
  await act(()=>{renderer=create(React.createElement(GameGuide,{body:'Keep your eyes on the highlighted game control.',target:'[data-game-guide-target="lives"]',onNext(){}}),{createNodeMock:n=>n.type==='section'?{getBoundingClientRect:()=>({width:420,height:120})}:null});});
  const guide=renderer.root.findByProps({'aria-label':'Game guidance'});
  assert.equal(guide.props.style.position,'fixed');
  assert.equal(guide.props.style.width,420,'the card must not expand across the Surface and rewrap itself');
  assert.equal(guide.props.style.left,350,'the fixed-width card stays aligned near the highlighted target');
  assert.equal(guide.props.style.top,228,'the card uses the available space above the low target');
  assert.deepEqual(observed,[target],'only the highlighted element drives repositioning; panel reflow must not create a feedback loop');
  callback?.();
  const after=renderer.root.findByProps({'aria-label':'Game guidance'}).props.style;
  assert.deepEqual({left:after.left,top:after.top,width:after.width},{left:350,top:228,width:420});
 }finally{if(renderer)await act(()=>renderer.unmount());delete globalThis.document;delete globalThis.window;delete globalThis.ResizeObserver;}
});
