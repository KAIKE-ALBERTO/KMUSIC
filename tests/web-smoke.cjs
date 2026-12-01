const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
class Element {
  constructor(id='') {
    this.id=id; this.style={}; this.dataset={}; this.value=''; this.innerHTML=''; this.textContent='';
    this.listeners={}; this.attributes={}; this.children=[]; this.classSet=new Set(); this.offsetTop=0;this.clientHeight=400;
    this.classList={add:(v)=>this.classSet.add(v),remove:(v)=>this.classSet.delete(v),
      contains:(v)=>this.classSet.has(v),toggle:(v,set)=>{const on=set===undefined?!this.classSet.has(v):set;on?this.classSet.add(v):this.classSet.delete(v);return on;}};
  }
  addEventListener(n,f){(this.listeners[n]??=[]).push(f)}
  fire(n,props={}){for(const fn of (this.listeners[n]||[]))fn({target:this,currentTarget:this,stopPropagation(){},...props})}
  setAttribute(k,v){this.attributes[k]=v} removeAttribute(k){delete this.attributes[k]}
  replaceChildren(){} appendChild(){} pause(){} load(){} play(){return Promise.resolve()} querySelector(){return new Element()}querySelectorAll(){return []}focus(){}scrollTo(){}
}
const elements = new Map();
const elt = id => {if(!elements.has(id))elements.set(id,new Element(id));return elements.get(id)};
const navs=['home','search','library'].map(id=>Object.assign(new Element(id),{dataset:{view:id}}));
const tabs=['liked','playlists','history','artists'].map(id=>Object.assign(new Element(id),{dataset:{tab:id}}));
const doc={querySelector:()=>new Element(),createElement:()=>Object.assign(new Element(),{remove(){}}),body:{appendChild(){}},documentElement:{style:{setProperty(){}}},getElementById:elt, addEventListener(n,f){this.events[n]=f},events:{},
 querySelectorAll(s){if(s.includes('.mobile-tab')||s.includes('.nav-link'))return navs;
  if(s==='.lib-tab')return tabs;
  return [];}};
let state={};
const storage={getItem:k=>state[k]??null,setItem:(k,v)=>{state[k]=v}};
class AudioMock{
 constructor(){this.currentTime=0;this.duration=200;this.volume=1;this.paused=true;this.events={};}
 setAttribute(){} removeAttribute(){} load(){} addEventListener(n,f){this.events[n]=f;}
 removeEventListener(n){delete this.events[n];}
 play(){this.paused=false;this.events.play?.();return Promise.resolve();}
 pause(){this.paused=true;this.events.pause?.();}
}
const tracks=[{videoId:'track1',title:'Faixa um',artist:'Artista um',artwork:'https://example.test/a.jpg',duration:200},
{videoId:'track2',title:'Faixa dois',artist:'Artista dois',artwork:'https://example.test/b.jpg',duration:200}];
const fetchMock=async url=>({ok:true,json:async()=>{
  if(String(url).startsWith('/api/audio_ready'))return {ready:true};
  if(String(url).startsWith('/api/charts'))return {tracks,artists:[]};
  if(String(url).startsWith('/api/lyrics'))return {lyrics:'',syncedLyrics:'[00:00.00]Primeira linha\n[00:02.00]Segunda linha',source:'LRCLIB'};
  if(String(url).startsWith('/api/network-info'))return {localIp:'127.0.0.1',port:5000};
  if(String(url).startsWith('/api/search'))return {tracks,artists:[]};
  return {};
}});
const sandbox={getComputedStyle:()=>({paddingTop:'0',paddingBottom:'0'}),window:{addEventListener(){}},document:doc,localStorage:storage,Audio:AudioMock,fetch:fetchMock,
  performance,AbortController,URL,URLSearchParams,Map,Set,Math,Date,JSON,Number,Promise,console,setTimeout,clearTimeout,
  navigator:{},MediaMetadata:class{},prompt:()=> 'Playlist de teste',confirm:()=>true,alert:()=>{}};
sandbox.window.navigator=sandbox.navigator;
vm.createContext(sandbox);
for(const f of ['api.js','library.js','player.js','app.js']){
 const file=path.join(__dirname,'..','web','js',f);
 vm.runInContext(fs.readFileSync(file,'utf8'),sandbox,{filename:f});
}
async function run(){
 doc.events.DOMContentLoaded();
 await new Promise(r=>setTimeout(r,40));
 assert(elt('homeTracksGrid').innerHTML.includes('Faixa um'),'cards should render');
 assert(elt('homeTracksGrid').innerHTML.includes('Faixa dois'),'second track should render');
 sandbox.window.playTrackFromList('charts',1);
 await new Promise(r=>setTimeout(r,30));
 assert.equal(sandbox.window.kmusicPlayer.currentTrack.videoId,'track2','queue click plays chosen track');
 assert.equal(elt('dockTitle').textContent,'Faixa dois','dock title should change');
 assert.equal(elt('immLyrics').innerHTML.includes('lyric-line'),true,'synced lyrics lines should render');
 elt('dockPlayBtn').fire('click');
 assert.equal(sandbox.window.kmusicPlayer.audio.paused,true,'play pause button should pause');
 elt('dockPlayBtn').fire('click');
 assert.equal(sandbox.window.kmusicPlayer.audio.paused,false,'play pause should resume');
 elt('dockMuteBtn').fire('click');
 assert.equal(sandbox.window.kmusicPlayer.audio.muted,true,'mute works');
 elt('dockRepeatBtn').fire('click');
 assert.equal(sandbox.window.kmusicPlayer.repeatMode,'all','repeat works');
 elt('dockShuffleBtn').fire('click');
 assert.equal(sandbox.window.kmusicPlayer.isShuffle,true,'shuffle works');
 elt('mobileLyricsBtn').fire('click');
 assert(elt('immersiveOverlay').classSet.has('open'),'mobile lyrics opens');
 elt('immCloseBtn').fire('click');
 assert(!elt('immersiveOverlay').classSet.has('open'),'close immersive');
 sandbox.window.navigateView('library');
 assert.equal(elt('viewLibrary').style.display,'block','library nav works');
 assert.equal(navs.find(x=>x.dataset.view==='library').attributes['aria-current'],'page','accessible tab');
 elt('dockQueueBtn').fire('click');
 assert(elt('queueDrawer').classSet.has('open'),'queue opens');
 assert(typeof sandbox.window.kmusicRenderQueue==='function','queue controls exported');
 const p = sandbox.window.kmusicPlayer;
 if (p.isShuffle) p.toggleShuffle();
 p.setQueue(tracks,0);
 elt('dockNextBtn').fire('click');
 assert.equal(p.currentTrack.videoId,'track2','next goes to second track');
 elt('dockPrevBtn').fire('click');
 assert.equal(p.currentTrack.videoId,'track1','previous returns to first track');
 const lib = sandbox.window.kmusicLibrary;
 const created = lib.createPlaylist('Nome anterior');
 assert(lib.renamePlaylist(created.id,'Nome novo'),'rename playlist');
 assert.equal(lib.getPlaylist(created.id).name,'Nome novo','new name persisted in memory');
 lib.deletePlaylist(created.id);
 assert.equal(lib.getPlaylist(created.id),null,'delete playlist');
 sandbox.window.navigateView('search');
 assert(elt('searchLanding').innerHTML.includes('Descubra'),'search suggestions are visible');
 console.log('PASS 20 checks: cards, playback, skip/back, lyrics, library CRUD, search suggestions and controls');
}
run().catch(e=>{console.error(e);process.exitCode=1});
