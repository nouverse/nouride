/**
 * The engine's script in an artifact served for editing: the one script that runs there (by its nonce; the page's own
 * do not), first in the document, before any byte of the page.
 *
 * It makes each element with a `data-mid` editable as plain text (an SVG `<text>` through an input laid over its box,
 * as SVG has no editable text of its own), and tells the dashboard each change: the element's id, its words by slot
 * before and after, and the script that computed it where `data-computed` names one. Every message carries the
 * channel id the dashboard put in the address, written into this script's text and not into an attribute. The DOM
 * functions it uses are taken from the prototypes as it starts, so a `<form name="querySelectorAll">` in the page
 * replaces nothing it calls. An element marked `data-nr-masked` (it holds a stored secret) is left alone.
 */

/** A channel id as the dashboard makes one: what goes into the script's text, so nothing else may. */
export const CHANNEL = /^[a-z0-9]{16,64}$/;

const BODY = String.raw`(function(){
"use strict";
var W=window,P=W.parent,D=document,DP=Document.prototype,EP=Element.prototype,NP=Node.prototype;
var g=function(o,k){return Object.getOwnPropertyDescriptor(o,k).get};
var qsa=DP.querySelectorAll,closest=EP.closest,getA=EP.getAttribute,setA=EP.setAttribute,hasA=EP.hasAttribute,box=EP.getBoundingClientRect;
var kids=g(NP,"childNodes"),type=g(NP,"nodeType"),ns=g(EP,"namespaceURI"),local=g(EP,"localName");
var dataGet=g(CharacterData.prototype,"data"),dataSet=Object.getOwnPropertyDescriptor(CharacterData.prototype,"data").set;
var contains=NP.contains,on=EventTarget.prototype.addEventListener,prevent=Event.prototype.preventDefault,make=DP.createElement,append=NP.appendChild,remove=EP.remove;
var bodyOf=g(DP,"body"),headOf=g(DP,"head"),valueGet=g(HTMLInputElement.prototype,"value"),valueSet=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;
var SVG="http://www.w3.org/2000/svg",said={};
function tell(m){m.nrArtifact=CH;P.postMessage(m,"*")}
function words(el){var out=[""],list=kids.call(el);for(var i=0;i<list.length;i++){var t=type.call(list[i]);if(t===1)out.push("");else if(t===3)out[out.length-1]+=dataGet.call(list[i])}return out}
function report(el){var id=getA.call(el,"data-mid");if(!id||hasA.call(el,"data-nr-masked"))return;var now=words(el),was=said[id];if(!was)return;
if(now.length!==was.before.length){tell({kind:"broken",id:id});return}
if(JSON.stringify(now)===JSON.stringify(was.last))return;was.last=now;tell({kind:"edit",id:id,before:was.before,after:now,computed:getA.call(el,"data-computed")})}
function within(host){var list=qsa.call(D,"[data-mid]");for(var i=0;i<list.length;i++){var el=list[i];if(el===host||contains.call(host,el))report(el)}}
function overlay(el){var id=getA.call(el,"data-mid"),r=box.call(el),w=words(el),slot=-1;
for(var i=0;i<w.length;i++)if(w[i].trim()){if(slot>=0)return;slot=i}if(slot<0)return;
var input=make.call(D,"input");valueSet.call(input,w[slot]);setA.call(input,"style","position:fixed;z-index:2147483647;left:"+r.left+"px;top:"+r.top+"px;width:"+Math.max(80,r.width+24)+"px;height:"+Math.max(22,r.height+6)+"px;font:14px system-ui;padding:2px 4px;border:2px solid #f97316;border-radius:6px;background:#fff;color:#111");
append.call(bodyOf.call(D)||D.documentElement,input);input.focus();
var done=function(){var list=kids.call(el),k=0,first=true,v=valueGet.call(input);for(var j=0;j<list.length;j++){var t=type.call(list[j]);if(t===1){k++;continue}if(t===3&&k===slot){dataSet.call(list[j],first?v:"");first=false}}remove.call(input);report(el)};
on.call(input,"keydown",function(e){if(e.key==="Enter"){prevent.call(e);done()}if(e.key==="Escape"){prevent.call(e);remove.call(input)}});on.call(input,"blur",done)}
function start(){var css=make.call(D,"style");css.textContent="[data-mid]:not([data-nr-masked]){outline:1px dashed rgba(249,115,22,.45);outline-offset:2px;cursor:text}[data-mid]:not([data-nr-masked]):focus{outline:2px solid #f97316}[data-computed]{outline-color:rgba(202,138,4,.9)!important}";append.call(headOf.call(D)||D.documentElement,css);
var list=qsa.call(D,"[data-mid]"),count=0;
for(var i=0;i<list.length;i++){var el=list[i];if(hasA.call(el,"data-nr-masked"))continue;var id=getA.call(el,"data-mid"),w=words(el);said[id]={before:w,last:w};count++;
if(ns.call(el)===SVG){if(local.call(el)==="text"||local.call(el)==="tspan")on.call(el,"click",function(e){prevent.call(e);e.stopPropagation();overlay(e.currentTarget)});continue}
setA.call(el,"contenteditable","plaintext-only");setA.call(el,"spellcheck","true")}
on.call(D,"input",function(e){var host=closest.call(e.target,"[contenteditable]");if(host)within(host)},true);
on.call(D,"focusout",function(e){var host=e.target&&type.call(e.target)===1?closest.call(e.target,"[contenteditable]"):null;if(host)within(host)},true);
on.call(D,"keydown",function(e){if(e.key==="Enter"&&e.target&&type.call(e.target)===1&&closest.call(e.target,"[contenteditable]"))prevent.call(e)},true);
on.call(D,"click",function(e){var t=e.target;if(t&&type.call(t)===1&&closest.call(t,"a"))prevent.call(e)},true);
on.call(D,"drop",function(e){prevent.call(e)},true);on.call(D,"dragover",function(e){prevent.call(e)},true);
on.call(D,"focusin",function(e){var t=e.target,el=t&&type.call(t)===1?closest.call(t,"[data-computed]"):null;if(el)tell({kind:"computed",id:getA.call(el,"data-mid"),script:getA.call(el,"data-computed")})},true);
tell({kind:"ready",count:count})}
if(D.readyState==="loading")on.call(D,"DOMContentLoaded",start);else start()})();`;

/** The script for one load: the channel written into its text. `channel` must match `CHANNEL`. */
export function editScript(channel: string): string {
  if (!CHANNEL.test(channel)) throw new Error("not a channel id");
  return `var CH="${channel}";${BODY}`.replace("var CH=", "(function(){var CH=").concat("})();");
}
