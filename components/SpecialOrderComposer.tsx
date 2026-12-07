'use client';
import { QUOTATIONS_ENABLED } from '@/lib/cart-storage';
import {useEffect,useState} from 'react';
import IconSelect from './IconSelect';
import {specialCategory,specText,validSpecQuantity,isRainbowStrip,type OrderSpecs} from '@/lib/order-specs';
import {HOLE_COUNTS,holesLabel,isHoleCount,photoForHoles,type HoleCount} from '@/lib/drill-data';
import HoleDots from './HoleDots';
type Ref={id:number;name:string;hex?:string|null;iconKey?:string|null;refPhotoUrl?:string|null;holePhotos?:Partial<Record<HoleCount,string>>};
// The number of holes a buyer last chose stays chosen -- for the next shape,
// the next line, the next visit.
const HOLES_KEY='yoyo_hole_count';
export type SpecialLine={id:string;categoryId:number;categoryName:string;shapeId:number;shapeName:string;sizeId:number;colorId:number|null;colorName:string;colorHex:string;sizeMm:string;qty:number;requestType:'Place Order'|'Request Quotation';orderSpecs:OrderSpecs};
export default function SpecialOrderComposer({categoryId,categoryName,shapes,colors,sizes,onAdd,showRequestType=true}:{categoryId:number;categoryName:string;shapes:Ref[];colors:Ref[];sizes:{id:number;shapeId:number;sizeMm:string}[];onAdd:(line:SpecialLine)=>void;showRequestType?:boolean}) {
 const kind=specialCategory(categoryId);
 const [shapeId,setShape]=useState<number|'all'>('all'),[sizeId,setSize]=useState<number|'all'>('all');
 const [colorIds,setColors]=useState<number[]>([]),[mode,setMode]=useState<'default'|'custom'>('default');
 // Rainbow Corundum: on strips, or a loose packet of plain pieces per colour.
 const [packing,setPacking]=useState<'strip'|'loose'>('strip');
 const loose=kind==='rainbow'&&packing==='loose';
 const [holes,setHolesState]=useState<HoleCount>(1);
 useEffect(()=>{try{const n=Number(localStorage.getItem(HOLES_KEY));if(isHoleCount(n))setHolesState(n);}catch{}},[]);
 function setHoles(n:HoleCount){setHolesState(n);try{localStorage.setItem(HOLES_KEY,String(n));}catch{}}
 const [count,setCount]=useState<number|'all'>('all'),[quantity,setQuantity]=useState('');
 const [requestType,setRequestType]=useState<'Place Order'|'Request Quotation'>('Place Order');
 const [counts,setCounts]=useState<Record<number,number[]>>({}),[error,setError]=useState(''),[ready,setReady]=useState(kind==='drilled');
 useEffect(()=>{let active=true;if(kind==='rainbow'){fetch(`/api/category-order-options?categoryId=${categoryId}`,{cache:'no-store'}).then(async r=>{if(!r.ok)throw Error('Strip options are not configured yet. Please contact the team.');return r.json();}).then(data=>{if(active){setCounts(data.counts);setReady(true);}}).catch(e=>{if(active)setError(e.message);});}return()=>{active=false;};},[categoryId,kind]);
 const shape=shapes.find(s=>s.id===shapeId),size=sizes.find(s=>s.id===sizeId);
 const allowed=typeof sizeId==='number'?(counts[sizeId]||[]):[];
 const units=Number(quantity),qty=kind==='rainbow'&&!loose?units*Number(count):units;
 const spec:OrderSpecs=loose?{kind:'rainbow',packing:'loose'}:kind==='rainbow'?{kind:'rainbow',colorMode:mode,stonesPerStrip:Number(count),colors:mode==='custom'?colors.filter(c=>colorIds.includes(c.id)).map(c=>({id:c.id,name:c.name})).sort((a,b)=>a.id-b.id):[]}:{kind:'drilled',holes};
 const valid=(ready||loose)&&shape&&size&&size.shapeId===shape.id&&/^\d+$/.test(quantity)&&units>0&&validSpecQuantity(spec,qty)&&(loose?colorIds.length>0:kind==='rainbow'?allowed.includes(Number(count))&&(mode==='default'||(colorIds.length>0&&colorIds.length<=Number(count))):colorIds.length===1);
 function add(){if(!valid||!shape||!size)return;
  // Loose: one line per chosen colour, each with the quantity entered.
  if(loose){for(const c of colors.filter(c=>colorIds.includes(c.id)))onAdd({id:crypto.randomUUID(),categoryId,categoryName,shapeId:shape.id,shapeName:shape.name,sizeId:size.id,sizeMm:size.sizeMm,colorId:c.id,colorName:c.name,colorHex:c.hex||'#ccc',qty,requestType,orderSpecs:spec});setQuantity('');setError(colorIds.length>1?`Added ${colorIds.length} lines to order.`:'Added to order.');return;}
  const color=colors.find(c=>c.id===colorIds[0]);onAdd({id:crypto.randomUUID(),categoryId,categoryName,shapeId:shape.id,shapeName:shape.name,sizeId:size.id,sizeMm:size.sizeMm,colorId:kind==='rainbow'?null:color!.id,colorName:kind==='rainbow'?(mode==='default'?'Default colors':isRainbowStrip(spec)?spec.colors.map(c=>c.name).join(', '):''):color!.name,colorHex:color?.hex||'#ccc',qty,requestType,orderSpecs:spec});setQuantity('');setError('Added to order.');}
 return <div className="special-order-composer">
  {kind==='rainbow'&&<div className="rainbow-packing"><span className="po-label">Packing</span><div className="po-type-toggle" role="group" aria-label="Packing"><button type="button" className={packing==='strip'?'active':''} aria-pressed={packing==='strip'} onClick={()=>{setPacking('strip');setColors([]);}}>Strip</button><button type="button" className={packing==='loose'?'active':''} aria-pressed={packing==='loose'} onClick={()=>{setPacking('loose');setColors([]);}}>Loose packet</button></div></div>}
  {loose?null:kind==='rainbow'?<><fieldset><legend>Strip colors</legend><label><input type="radio" checked={mode==='default'} onChange={()=>setMode('default')}/> Default color</label><label><input type="radio" checked={mode==='custom'} onChange={()=>setMode('custom')}/> Custom colors</label></fieldset>{mode==='custom'&&<><IconSelect categoryId={categoryId} multiple options={colors} values={colorIds} onChange={setColors} leading="swatch" placeholder="Choose custom strip colors"/><p className="po-reference-hint">These colors form one strip request. The team will confirm the arrangement.</p></>}</>:<HoleCountPicker value={holes} onChange={setHoles} shape={shape}/>}
  <div className="po-add-form">
   <div><label className="po-label">Shape</label><IconSelect categoryId={categoryId} options={kind==='drilled'?shapes.map(s=>({...s,refPhotoUrl:photoForHoles(s,holes)})):shapes} value={shapeId} onChange={id=>{setShape(id);setSize('all');setCount('all');}} leading="icon" allLabel="Choose shape"/></div>
   <div><label className="po-label">Size (mm)</label><IconSelect categoryId={categoryId} optionKind="size" options={sizes.filter(s=>s.shapeId===shapeId).map(s=>({id:s.id,name:s.sizeMm+' mm'}))} value={sizeId} onChange={id=>{setSize(id);setCount('all');}} allLabel="Choose size"/></div>
   {loose?<div><label className="po-label">Colors</label><IconSelect categoryId={categoryId} multiple options={colors} values={colorIds} onChange={setColors} leading="swatch" placeholder="Choose colors"/></div>:kind==='rainbow'?<div><label className="po-label">Stones per strip</label><select aria-label="Stones per strip" value={count} onChange={e=>setCount(e.target.value==='all'?'all':Number(e.target.value))}><option value="all">{sizeId==='all'?'Choose size first':allowed.length?'Choose stone count':'No strip counts configured'}</option>{allowed.map(n=><option key={n} value={n}>{n} stones / strip</option>)}</select></div>:<div><label className="po-label">Color</label><IconSelect categoryId={categoryId} options={colors} value={colorIds[0]??'all'} onChange={id=>setColors(id==='all'?[]:[id])} leading="swatch" allLabel="Choose color"/></div>}
   <div><label className="po-label">{kind==='rainbow'&&!loose?'Number of strips':loose&&colorIds.length>1?'Quantity per color (pcs)':'Quantity (pcs)'}</label><input aria-label={kind==='rainbow'&&!loose?'Number of strips':loose?'Loose packet quantity':'Drilled stone quantity'} inputMode="numeric" value={quantity} onChange={e=>setQuantity(e.target.value.replace(/\D/g,''))}/></div>
  </div>
  <div hidden={!showRequestType||!QUOTATIONS_ENABLED} className="po-type-toggle" role="group" aria-label="Special order request type"><button type="button" className={requestType==='Place Order'?'active':''} aria-pressed={requestType==='Place Order'} onClick={()=>setRequestType('Place Order')}>Purchase</button><button type="button" className={requestType==='Request Quotation'?'active':''} aria-pressed={requestType==='Request Quotation'} onClick={()=>setRequestType('Request Quotation')}>Request Quotation</button></div>
  {valid&&<p role="status">{specText(spec,qty)} · {loose&&colorIds.length>1?`${colorIds.length} colors × ${qty.toLocaleString('en-IN')} pcs`:`${qty.toLocaleString('en-IN')} stones total`}</p>}
  <button type="button" className="po-add-line-btn" disabled={!valid} onClick={add}>+ Add line to order</button>
  {error&&<p role="status">{error}</p>}
 </div>;
}

/** Number of holes, as three cards showing the chosen stone drilled that many
 *  times (or a drawn stone until one is chosen, or when that photo isn't made). */
function HoleCountPicker({value,onChange,shape}:{value:HoleCount;onChange:(n:HoleCount)=>void;shape?:Ref}) {
 return <div className="hole-picker">
  <div className="hole-picker-head"><span className="po-label">Number of holes</span><span className="hole-picker-note">Stays chosen for your next stones</span></div>
  <div className="hole-picker-options" role="radiogroup" aria-label="Number of holes">
   {HOLE_COUNTS.map(n=>{const photo=shape?.holePhotos?.[n];return <button type="button" role="radio" aria-checked={value===n} key={n} className={`hole-option${value===n?' active':''}`} onClick={()=>onChange(n)}>
    <span className="hole-option-photo">{photo?<img src={photo} alt=""/>:<HoleDots count={n} size={40}/>}</span>
    <span className="hole-option-label">{holesLabel(n)}</span>
   </button>;})}
  </div>
 </div>;
}
