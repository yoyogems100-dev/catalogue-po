import test from 'node:test';
import assert from 'node:assert/strict';
import {validSpecQuantity,specText,specKey} from '../lib/order-specs';
test('strip counts and drill choices keep order lines distinct',()=>{
 const a={kind:'rainbow' as const,colorMode:'custom' as const,stonesPerStrip:100,colors:[{id:4,name:'Blue'}]};
 assert(validSpecQuantity(a,200));assert(!validSpecQuantity(a,201));assert(!validSpecQuantity(a,0));
 assert(!validSpecQuantity(a,2147483700));assert(specText(a,200).includes('2 strips × 100'));
 assert.notEqual(specKey(a),specKey({...a,stonesPerStrip:56}));
 assert.notEqual(specKey({kind:'drilled',drill:'half'}),specKey({kind:'drilled',drill:'full'}));
});
test('category validation requires configured counts, canonical colors and explicit drill choice',async()=>{
 process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'https://example.supabase.co';process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'synthetic-test-key';
 const {validateOrderSpecs}=await import('../lib/validate-order-specs');
 const rows:any={shape_sizes:[{id:10,shape_id:2}],category_shape_sizes:[{category_id:29,shape_size_id:10},{category_id:20,shape_size_id:10}],category_shapes:[{category_id:29,shape_id:2},{category_id:20,shape_id:2}],category_colors:[{category_id:29,color_id:4},{category_id:20,color_id:4}],colors:[{id:4,name:'Blue'}],rainbow_strip_options:[{category_id:29,shape_size_id:10,allowed_counts:[56,100]}]};
 const database={from(name:string){let data=rows[name];const q:any={select(){return q},eq(k:string,v:any){data=data.filter((r:any)=>r[k]===v);return q},in(k:string,v:any[]){data=data.filter((r:any)=>v.includes(r[k]));return q},limit(n:number){data=data.slice(0,n);return q},maybeSingle(){return Promise.resolve({data:data[0]||null,error:null})},then(resolve:any){return Promise.resolve({data,error:null}).then(resolve)}};return q;}};
 const line:any={categoryId:29,shapeId:2,sizeId:10,colorId:null,qty:200,orderSpecs:{kind:'rainbow',colorMode:'custom',stonesPerStrip:100,colors:[{id:4,name:'Untrusted name'}]}};
 const [saved]=await validateOrderSpecs([line],database);assert.equal(saved.colorId,null);assert.equal(saved.orderSpecs.colors[0].name,'Blue');
 await assert.rejects(validateOrderSpecs([{...line,orderSpecs:undefined}],database));
 await assert.rejects(validateOrderSpecs([{...line,qty:150}],database));
 await assert.rejects(validateOrderSpecs([{...line,shapeId:3}],database));
 await assert.rejects(validateOrderSpecs([{...line,qty:144,orderSpecs:{...line.orderSpecs,stonesPerStrip:72}}],database));
 const drilled={...line,categoryId:20,colorId:4,qty:5,orderSpecs:{kind:'drilled',drill:'full'}};
 assert.equal((await validateOrderSpecs([drilled],database))[0].orderSpecs.drill,'full');
 await assert.rejects(validateOrderSpecs([{...drilled,orderSpecs:{kind:'drilled',drill:'other'}}],database));
});
test('an ordinary category (not Moissanite/Rainbow/Hole-Punched) still verifies shape, size and color are actually linked',async()=>{
 process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'https://example.supabase.co';process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'synthetic-test-key';
 const {validateOrderSpecs}=await import('../lib/validate-order-specs');
 const rows:any={
  shape_sizes:[{id:10,shape_id:2},{id:11,shape_id:3}],
  category_shape_sizes:[{category_id:1,shape_size_id:10}],
  category_shapes:[{category_id:1,shape_id:2}],
  category_colors:[{category_id:1,color_id:4}]
 };
 const database={from(name:string){let data=rows[name]||[];const q:any={select(){return q},eq(k:string,v:any){data=data.filter((r:any)=>r[k]===v);return q},in(k:string,v:any[]){data=data.filter((r:any)=>v.includes(r[k]));return q},limit(n:number){data=data.slice(0,n);return q},maybeSingle(){return Promise.resolve({data:data[0]||null,error:null})},then(resolve:any){return Promise.resolve({data,error:null}).then(resolve)}};return q;}};
 const line:any={categoryId:1,shapeId:2,sizeId:10,colorId:4,qty:50};
 // A genuinely linked shape+size+color combo is accepted unchanged.
 assert.deepEqual((await validateOrderSpecs([line],database))[0],line);
 // A shape that exists globally but was never linked to this category is rejected.
 await assert.rejects(validateOrderSpecs([{...line,shapeId:3}],database));
 // A size that belongs to a different shape than the one selected is rejected,
 // even though that size id is real and linked to *some* shape in this category.
 await assert.rejects(validateOrderSpecs([{...line,sizeId:11}],database));
 // A color never linked to this category is rejected.
 await assert.rejects(validateOrderSpecs([{...line,colorId:99}],database));
 // A category that lists which materials each shape+size comes in (Semi
 // Precious Beads) only accepts a listed pair; every other category, with no
 // such list, is unaffected (checked above).
 rows.category_colors.push({category_id:1,color_id:5});
 rows.category_size_colors=[{category_id:1,shape_size_id:10,color_id:4}];
 assert.deepEqual((await validateOrderSpecs([line],database))[0],line);
 await assert.rejects(validateOrderSpecs([{...line,colorId:5}],database),/not offered in the chosen material/);
 // A null sizeId (free-text custom size range) skips the size check but still
 // requires the shape and color to be linked.
 const custom={...line,sizeId:null};
 assert.deepEqual((await validateOrderSpecs([custom],database))[0],custom);
 await assert.rejects(validateOrderSpecs([{...custom,colorId:99}],database));
});
test('Rainbow Corundum loose packets are plain pieces in one linked colour',async()=>{
 const {quantityFactor,isRainbowStrip,isRainbowLoose}=await import('../lib/order-specs');
 const loose={kind:'rainbow' as const,packing:'loose' as const};
 assert(validSpecQuantity(loose,37));assert.equal(quantityFactor(loose),1);assert.equal(specText(loose,37),'Loose packet');
 assert(isRainbowLoose(loose));assert(!isRainbowStrip(loose));
 // Strip lines saved before the choice existed still read as strips.
 const old={kind:'rainbow' as const,colorMode:'default' as const,stonesPerStrip:100,colors:[]};
 assert(isRainbowStrip(old));assert.equal(quantityFactor(old),100);
 process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'https://example.supabase.co';process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'synthetic-test-key';
 const {validateOrderSpecs}=await import('../lib/validate-order-specs');
 const rows:any={shape_sizes:[{id:10,shape_id:2}],category_shape_sizes:[{category_id:29,shape_size_id:10}],category_shapes:[{category_id:29,shape_id:2}],category_colors:[{category_id:29,color_id:4}],colors:[{id:4,name:'Blue'}],rainbow_strip_options:[]};
 const database={from(name:string){let data=rows[name];const q:any={select(){return q},eq(k:string,v:any){data=data.filter((r:any)=>r[k]===v);return q},in(k:string,v:any[]){data=data.filter((r:any)=>v.includes(r[k]));return q},limit(n:number){data=data.slice(0,n);return q},maybeSingle(){return Promise.resolve({data:data[0]||null,error:null})},then(resolve:any){return Promise.resolve({data,error:null}).then(resolve)}};return q;}};
 const line:any={categoryId:29,shapeId:2,sizeId:10,colorId:4,qty:37,orderSpecs:{kind:'rainbow',packing:'loose',stonesPerStrip:5}};
 const [saved]=await validateOrderSpecs([line],database);
 assert.equal(saved.colorId,4);assert.deepEqual(saved.orderSpecs,{kind:'rainbow',packing:'loose'});
 await assert.rejects(validateOrderSpecs([{...line,colorId:null}],database));
 await assert.rejects(validateOrderSpecs([{...line,colorId:99}],database));
});
