import { validateOrderSpecs } from '@/lib/validate-order-specs';
import { linkOrderSizes } from '@/lib/link-order-sizes';
import { validLineQuantity } from '@/lib/order-specs';
import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { getCategoryPricing } from '@/lib/pricing';
import { lineInrPrice } from '@/lib/pricing-calc';
import { catalogueChanged } from '@/lib/catalogue-cache';
import { ANY_CATEGORY_ID } from '@/lib/cart-storage';

export async function POST(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  catalogueChanged();

  const orderId = Number(params.id);
  const { data: order } = await supabaseAdmin.from('orders').select('id').eq('id', orderId).single();
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

  const body=await req.json();
  const updates=Array.isArray(body.updates)?body.updates:[], removedIds=Array.isArray(body.removedIds)?body.removedIds:[];
  // Admin may leave a quantity for later (saved as 0, shown "Qty to confirm").
  const allowQtyLater={allowQtyLater:true};
  let validRawNewItems:any[];
  let patches:{id:number;patch:Record<string,any>}[]=[];
  try {
    const rawNew=(Array.isArray(body.newItems)?body.newItems:[]).map((n:any)=>({...n,qty:n.quantity}));
    // A size picked from the shape's full list is linked to the stone first.
    await linkOrderSizes(rawNew,supabaseAdmin);
    validRawNewItems=await validateOrderSpecs(rawNew,undefined,allowQtyLater);
    const existing=await supabaseAdmin.from('order_items').select('*').eq('order_id',orderId);
    if(existing.error)throw Error('Could not load order lines.');
    for(const u of updates){
      const item=existing.data?.find(i=>i.id===u.id);
      if(!item)throw Error('This line is no longer on the order. Reload the page.');
      const quantity=Number(u.quantity);
      // Only what was sent changes: a plain quantity edit sends nothing else.
      // categoryId 0 = no category ("Stone to confirm").
      const categoryChanged=u.categoryId!==undefined&&Number(u.categoryId)!==(item.category_id??ANY_CATEGORY_ID);
      const next={
        categoryId:u.categoryId!==undefined?Number(u.categoryId):(item.category_id??ANY_CATEGORY_ID),
        shapeId:u.shapeId?Number(u.shapeId):item.shape_id,
        sizeId:u.sizeId?Number(u.sizeId):item.shape_size_id,
        colorId:u.colorId?Number(u.colorId):item.color_id,
        qty:quantity,
        // Options like a quality grade or strip belong to the old category.
        orderSpecs:categoryChanged?undefined:(item.order_specs||undefined)
      };
      const optionsChanged=categoryChanged||next.shapeId!==item.shape_id||next.sizeId!==item.shape_size_id||next.colorId!==item.color_id;
      if(optionsChanged){
        if(!next.shapeId)throw Error('Choose a shape for this line.');
        await linkOrderSizes([next],supabaseAdmin);
        await validateOrderSpecs([next],undefined,allowQtyLater);
      } else if(!validLineQuantity(item.order_specs,quantity,true)) throw Error('Enter whole quantities; rainbow quantities must be complete strips.');
      const patch:Record<string,any>={quantity};
      if(optionsChanged){patch.shape_id=next.shapeId;patch.shape_size_id=next.sizeId;patch.color_id=next.colorId;}
      if(categoryChanged){patch.category_id=next.categoryId===ANY_CATEGORY_ID?null:next.categoryId;patch.order_specs=null;}
      patches.push({id:item.id,patch});
    }
  } catch(error){return NextResponse.json({error:error instanceof Error?error.message:'Invalid order options'},{status:400});}
  // Each update targets a distinct order_items row, so they're independent
  // writes -- no reason to pay for N sequential round-trips one at a time.
  const updateResults=await Promise.all(patches.map(({id,patch})=>supabaseAdmin.from('order_items').update(patch).eq('id',id).eq('order_id',orderId)));
  if(updateResults.some(r=>r.error))return NextResponse.json({error:'The line change could not be saved.'},{status:400});
  if(removedIds.length){const {error}=await supabaseAdmin.from('order_items').delete().in('id',removedIds).eq('order_id',orderId);if(error)return NextResponse.json({error:'Removal could not be saved.'},{status:400});}
  const newItemCategoryIds = [...new Set(validRawNewItems.map((n: any) => n.categoryId))].filter((id) => id !== ANY_CATEGORY_ID);
  const newItemPricingByCategory = new Map(
    await Promise.all(newItemCategoryIds.map(async (id) => [id, await getCategoryPricing(id, supabaseAdmin)] as const))
  );
  const validNewItems = validRawNewItems.map((n: any) => {
    const pricing = newItemPricingByCategory.get(n.categoryId);
    const unitPrice = !n.orderSpecs && pricing ? lineInrPrice(pricing, n.shapeId, n.sizeId, n.colorId) : null;
    return {
      order_id: orderId,
      category_id: n.categoryId === ANY_CATEGORY_ID ? null : n.categoryId,
      shape_id: n.shapeId,
      shape_size_id: n.sizeId,
      color_id: n.colorId,
      quantity: n.quantity,
      order_specs: n.orderSpecs || null,
      unit_price: unitPrice
    };
  });

  if (validNewItems.length > 0) {
    const {error}=await supabaseAdmin.from('order_items').insert(validNewItems);
    if(error)return NextResponse.json({error:'New lines could not be saved. Please reload the order before retrying.'},{status:400});
  }

  await supabaseAdmin.from('orders').update({ updated_at: new Date().toISOString() }).eq('id', orderId);
  await supabaseAdmin.from('order_notes').insert({
    order_id: orderId,
    author_type: 'admin',
    message: 'Order edited by admin (offline/phone request)',
    internal_only: false
  });

  return NextResponse.json({ ok: true });
}
