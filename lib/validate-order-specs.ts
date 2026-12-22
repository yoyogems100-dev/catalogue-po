import {supabaseAdmin} from './supabase-admin';
import {ANY_CATEGORY_ID} from './cart-storage';
import {specialCategory,validLineQuantity,gradeSpec,optionSpec,type OrderSpecs} from './order-specs';
import {hasOwnColors,colorFitsShape} from './shape-colors';
import {normalWeight,weightList} from './size-weights';
import {parseCategoryQualities,parseShapeQualities,lineQualities,QUALITIES_SETTING_KEY,SHAPE_QUALITIES_SETTING_KEY,TYPES_SETTING_KEY,parseCategoryTypes,typesFor,type CategoryQualities,type ShapeQualities} from './qualities';
// Canonicalize only the two scoped category configurations before any order writes.
export async function validateOrderSpecs<T extends {categoryId:number;shapeId:number;sizeId:number|null;colorId:number|null;qty:number;orderSpecs?:OrderSpecs|null}>(items:T[], database:any=supabaseAdmin, options:{allowQtyLater?:boolean}={}):Promise<T[]> {
 const result:T[]=[];
 // The qualities each category offers, read once and only if a line has one.
 let qualities:CategoryQualities|null=null;
 let shapeQualities:ShapeQualities|null=null;
 let types:CategoryQualities|null=null;
 for(const item of items) {
  // A Quick Order line with the stone left to the team: a real shape, a size
  // of that shape and a real colour, and no stone-specific options.
  if(item && item.categoryId===ANY_CATEGORY_ID) {
   if(!Number.isSafeInteger(item.shapeId)||item.shapeId<=0||item.sizeId===null||!Number.isSafeInteger(item.sizeId)||item.sizeId<=0||item.colorId===null||item.orderSpecs)throw Error('Choose valid shape, size and color options.');
   const [size,color]=await Promise.all([
    database.from('shape_sizes').select('shape_id').eq('id',item.sizeId).maybeSingle(),
    database.from('colors').select('id').eq('id',item.colorId).maybeSingle()
   ]);
   if(size.error||color.error)throw Error('Could not validate the order options. Please retry.');
   if(!size.data||size.data.shape_id!==item.shapeId||!color.data)throw Error('Choose a size that matches the selected shape.');
   if(!validLineQuantity(null,item.qty,options.allowQtyLater))throw Error('Use whole quantities.');
   result.push(item);continue;
  }
  if(!item || ![item.categoryId,item.shapeId].every(n=>Number.isSafeInteger(n)&&n>0) || (item.sizeId!==null && (!Number.isSafeInteger(item.sizeId)||item.sizeId<=0)))throw Error('Choose valid category, shape and size options.');
  if(item.categoryId===34) {
   const [size,linkedSize,shape,color]=await Promise.all([
    database.from('shape_sizes').select('shape_id').eq('id',item.sizeId).maybeSingle(),
    database.from('category_shape_sizes').select('shape_size_id').eq('category_id',34).eq('shape_size_id',item.sizeId).maybeSingle(),
    database.from('category_shapes').select('shape_id').eq('category_id',34).eq('shape_id',item.shapeId).maybeSingle(),
    database.from('category_colors').select('color_id').eq('category_id',34).eq('color_id',item.colorId).maybeSingle()
   ]);
   if([size,linkedSize,shape,color].some(r=>r.error))throw Error('Could not verify Moissanite options. Please retry.');
   if(!size.data||size.data.shape_id!==item.shapeId||!linkedSize.data||!shape.data||!color.data)throw Error('Moissanite options have changed. Choose an available shape and size with White (DEF).');
  }
  const kind=specialCategory(item.categoryId);
  if(!validLineQuantity(item.orderSpecs,item.qty,options.allowQtyLater))throw Error('Use whole quantities; rainbow quantities must be complete strips.');
  if(!kind) {
   // A quality grade is the one spec an ordinary category can carry, and only
   // one of the grades that category offers. It stays optional so older
   // screens that don't ask for it (admin order builder, order edits) still work.
   let canonical:OrderSpecs|null|undefined;
   // Qualities and types, read once and only if a line needs them.
   const loadOptions=async()=>{
    if(qualities&&shapeQualities&&types)return;
    const [row,shapeRow,typeRow]=await Promise.all([
     database.from('settings').select('value').eq('key',QUALITIES_SETTING_KEY).maybeSingle(),
     database.from('settings').select('value').eq('key',SHAPE_QUALITIES_SETTING_KEY).maybeSingle(),
     database.from('settings').select('value').eq('key',TYPES_SETTING_KEY).maybeSingle()
    ]);
    if(row.error||shapeRow.error||typeRow.error)throw Error('Could not validate category options. Please retry.');
    qualities=parseCategoryQualities(row.data?.value);
    shapeQualities=parseShapeQualities(shapeRow.data?.value);
    types=parseCategoryTypes(typeRow.data?.value);
   };
   if(item.orderSpecs) {
    const spec=item.orderSpecs as any;
    if(spec?.kind==='carat') {
     // Carat lines only for sizes the category sells by carat, at its own rate.
     const rate=item.sizeId===null?null:await database.from('category_shape_sizes').select('pcs_per_ct').eq('category_id',item.categoryId).eq('shape_size_id',item.sizeId).maybeSingle();
     if(rate?.error)throw Error('Could not validate category options. Please retry.');
     if(!rate?.data?.pcs_per_ct||rate.data.pcs_per_ct!==spec.pcsPerCt)throw Error('The carat conversion for this size has changed. Please add the line again.');
     canonical={kind:'carat',pcsPerCt:spec.pcsPerCt};
    } else {
     if(spec?.kind!=='grade')throw Error('This quality is not offered for this category. Please choose the quality again.');
     await loadOptions();
     const grade=typeof spec.grade==='string'&&spec.grade?spec.grade:null;
     const type=typeof spec.type==='string'&&spec.type?spec.type:null;
     // A shape/cut's own list (Green OSP HW: 3A / AA) replaces its category's.
     if(grade&&!lineQualities(qualities,shapeQualities,item.categoryId,item.shapeId).includes(grade))throw Error('This quality is not offered for this category. Please choose the quality again.');
     const offered=typesFor(types,item.categoryId);
     if(type&&!offered.includes(type))throw Error('This type is not offered for this category. Please choose the type again.');
     // A weight of 1000 pcs must be one this size is listed in (Swiss HHW).
     let weight:string|null=null;
     if(spec.weight!==undefined&&spec.weight!==null&&spec.weight!=='') {
      weight=normalWeight(spec.weight);
      const listed=weight&&item.sizeId!==null?await database.from('category_shape_sizes').select('weight_options').eq('category_id',item.categoryId).eq('shape_size_id',item.sizeId).maybeSingle():null;
      if(listed?.error)throw Error('Could not validate category options. Please retry.');
      if(!weight||!weightList(listed?.data?.weight_options).includes(weight))throw Error('This weight is not offered for this size. Please choose the weight again.');
     }
     // A line without a type (Quick Order, voice, paste, admin) is the default: the first type.
     canonical=optionSpec(grade,type||offered[0],weight)??null;
    }
   } else {
    await loadOptions();
    const offered=typesFor(types,item.categoryId);
    if(offered.length)canonical=gradeSpec(null,offered[0]);
   }
   // Every other category (everything but Moissanite/Rainbow Corundum/Hole
   // Punched, handled above) previously skipped verification entirely -- a
   // request could reference any real shape/size/color id in the system, not
   // just ones this category actually offers. sizeId can legitimately be null
   // here (a free-text custom size range has no shape_sizes row), but shape
   // and color -- and the size when one is given -- must be linked.
   const checks:Promise<any>[]=[database.from('category_shapes').select('shape_id').eq('category_id',item.categoryId).eq('shape_id',item.shapeId).maybeSingle()];
   if(item.sizeId!==null)checks.push(database.from('category_shape_sizes').select('shape_size_id').eq('category_id',item.categoryId).eq('shape_size_id',item.sizeId).maybeSingle());
   if(item.colorId!==null)checks.push(database.from('category_colors').select('color_id').eq('category_id',item.categoryId).eq('color_id',item.colorId).maybeSingle());
   const linkResults=await Promise.all(checks);
   if(linkResults.some(r=>r.error))throw Error('Could not validate category options. Please retry.');
   if(linkResults.some(r=>!r.data))throw Error('Choose a shape, size and color that are available for this category.');
   if(item.sizeId!==null) {
    const size=await database.from('shape_sizes').select('shape_id').eq('id',item.sizeId).maybeSingle();
    if(size.error)throw Error('Could not validate category options. Please retry.');
    if(!size.data||size.data.shape_id!==item.shapeId)throw Error('Choose a size that matches the selected shape.');
   }
   // Rose Cut in CZ comes only in its own colours, and they in no other CZ shape.
   if(item.colorId!==null&&hasOwnColors(item.categoryId)) {
    const color=await database.from('colors').select('name').eq('id',item.colorId).maybeSingle();
    if(color.error||!color.data)throw Error('Could not validate category options. Please retry.');
    if(!colorFitsShape(item.categoryId,item.shapeId,color.data.name))throw Error('This shape is not offered in the chosen color. Please choose again.');
   }
   // Categories that list which colours/materials each shape+size comes in
   // (Semi Precious Beads) only accept those pairs.
   if(item.sizeId!==null&&item.colorId!==null) {
    const pair=await database.from('category_size_colors').select('color_id').eq('category_id',item.categoryId).eq('shape_size_id',item.sizeId).eq('color_id',item.colorId).maybeSingle();
    if(pair.error)throw Error('Could not validate category options. Please retry.');
    if(!pair.data) {
     const listed=await database.from('category_size_colors').select('color_id').eq('category_id',item.categoryId).limit(1);
     if(listed.error)throw Error('Could not validate category options. Please retry.');
     if(listed.data?.length)throw Error('This shape and size is not offered in the chosen material. Please choose again.');
    }
   }
   result.push(canonical!==undefined?{...item,orderSpecs:canonical}:item);continue;
  }
  const spec=item.orderSpecs;
  if(!spec||spec.kind!==kind)throw Error('Choose the strip or drill options for this category before submitting.');
  const [size,link,shapeLink]=await Promise.all([
   database.from('shape_sizes').select('id,shape_id').eq('id',item.sizeId).maybeSingle(),
   database.from('category_shape_sizes').select('shape_size_id').eq('category_id',item.categoryId).eq('shape_size_id',item.sizeId).maybeSingle(),
   database.from('category_shapes').select('shape_id').eq('category_id',item.categoryId).eq('shape_id',item.shapeId).maybeSingle()
  ]);
  if(size.error||link.error||shapeLink.error)throw Error('Could not validate category options. Please retry.');
  if(!size.data||size.data.shape_id!==item.shapeId||!link.data||!shapeLink.data)throw Error('Choose a linked shape and size.');
  if(spec.kind==='drilled') {
   const holes=(spec as any).holes, drill=(spec as any).drill;
   if(!(holes===1||holes===2||holes===3)&&!['half','full'].includes(drill))throw Error('Choose 1, 2 or 3 holes.');
   const color=await database.from('category_colors').select('color_id').eq('category_id',item.categoryId).eq('color_id',item.colorId).maybeSingle();
   if(color.error||!color.data)throw Error('Choose a linked color.');
   result.push({...item,orderSpecs:holes===1||holes===2||holes===3?{kind:'drilled',holes}:{kind:'drilled',drill}});continue;
  }
  // A loose packet: plain pieces in one colour linked to the category.
  if(spec.packing==='loose') {
   if(item.colorId===null||!Number.isSafeInteger(item.colorId))throw Error('Choose a color for the loose packet.');
   const color=await database.from('category_colors').select('color_id').eq('category_id',item.categoryId).eq('color_id',item.colorId).maybeSingle();
   if(color.error)throw Error('Could not validate category options. Please retry.');
   if(!color.data)throw Error('Choose only colors linked to Rainbow Corundum.');
   result.push({...item,orderSpecs:{kind:'rainbow',packing:'loose'}});continue;
  }
  if(!['default','custom'].includes(spec.colorMode))throw Error('Choose Default color or Custom colors.');
  const rules=await database.from('rainbow_strip_options').select('allowed_counts').eq('category_id',item.categoryId).eq('shape_size_id',item.sizeId).maybeSingle();
  if(rules.error||!rules.data?.allowed_counts.includes(spec.stonesPerStrip))throw Error('This stone count is not offered for the selected shape and size.');
  let colors:{id:number;name:string}[]=[];
  if(spec.colorMode==='custom') {
   if(!Array.isArray(spec.colors)||spec.colors.length<1||spec.colors.length>spec.stonesPerStrip||spec.colors.length>100)throw Error('Choose custom colors for this strip.');
   const ids=[...new Set(spec.colors.map(c=>c.id))].sort((a,b)=>a-b);
   const [linked,master]=await Promise.all([database.from('category_colors').select('color_id').eq('category_id',item.categoryId).in('color_id',ids),database.from('colors').select('id,name').in('id',ids)]);
   if(linked.error||master.error||linked.data?.length!==ids.length||master.data?.length!==ids.length)throw Error('Choose only colors linked to Rainbow Corundum.');
   colors=ids.map(id=>master.data!.find(c=>c.id===id)!);
  }
  result.push({...item,colorId:null,orderSpecs:{kind:'rainbow',colorMode:spec.colorMode,stonesPerStrip:spec.stonesPerStrip,colors}});
 }
 return result;
}
