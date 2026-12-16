import { qualitiesFor, type CategoryQualities } from './qualities';
import { weightText } from './size-weights';
// Stable IDs from the existing YOYO catalogue; names may be edited without changing behavior.
export const RAINBOW_CATEGORY_ID = 29;
export const DRILLED_CATEGORY_ID = 20;
export function specialCategory(id:number) { return id===RAINBOW_CATEGORY_ID ? 'rainbow' : id===DRILLED_CATEGORY_ID ? 'drilled' : null; }
// Hole Punched lines carry how many holes (1-3). Lines from before that carried
// half/full drill instead; they're still read, never written.
export type DrilledSpec = {kind:'drilled'; holes:1|2|3} | {kind:'drilled'; drill:'half'|'full'};
export function drilledHoles(spec?:OrderSpecs|null):1|2|3|null { return spec?.kind==='drilled' && 'holes' in spec ? spec.holes : null; }
// Rainbow Corundum comes on strips or as a loose packet. Strip lines from
// before the choice carry no packing; they are strips.
export type RainbowStripSpec = {kind:'rainbow'; packing?:'strip'; colorMode:'default'|'custom'; stonesPerStrip:number; colors:{id:number;name:string}[]};
export type RainbowLooseSpec = {kind:'rainbow'; packing:'loose'};
export function isRainbowStrip(spec?:OrderSpecs|null): spec is RainbowStripSpec { return spec?.kind==='rainbow' && spec.packing!=='loose'; }
export function isRainbowLoose(spec?:OrderSpecs|null): spec is RainbowLooseSpec { return spec?.kind==='rainbow' && spec.packing==='loose'; }
export type OrderSpecs = RainbowStripSpec | RainbowLooseSpec | DrilledSpec | GradeSpec | {kind:'carat'; pcsPerCt:number};

// Moissanite melee is ordered by whole carats: the line's qty stays in pieces,
// always a whole number of carats times the size's pieces-per-carat.
export function caratSpec(pcsPerCt: number): OrderSpecs { return { kind: 'carat', pcsPerCt }; }
/** Carats for a pieces count, rounded UP to a whole carat. */
export function caratsFor(pcs: number, pcsPerCt: number): number { return pcs > 0 ? Math.ceil(pcs / pcsPerCt) : 0; }

// Quality grades offered inside a category, chosen alongside colour/shape/size
// rather than as separate categories. (The CZ grades predate this and are
// their own categories -- 3A/4A/5A Quality CZ, 7A Quality.) Stored on the line
// as order_specs {kind:'grade', grade}. Which categories offer which is set
// in admin (lib/qualities.ts); without that map, the built-in lists apply.
export function categoryGrades(categoryId: number, qualities?: CategoryQualities | null): string[] { return qualitiesFor(qualities, categoryId); }
// The same spec carries the line's type (TSP / OSP / Chatam...) for
// categories that have types, and the chosen weight of 1000 pcs (gm) for
// sizes that come in several weights (Swiss HHW, lib/size-weights.ts); any
// part may be absent.
export type GradeSpec = {kind:'grade'; grade?:string; type?:string; weight?:string};
export function gradeSpec(grade?: string | null, type?: string | null, weight?: string | null): GradeSpec { return { kind: 'grade', ...(grade ? { grade } : {}), ...(type ? { type } : {}), ...(weight ? { weight } : {}) }; }
/** gradeSpec, or nothing when no part is set. */
export function optionSpec(grade?: string | null, type?: string | null, weight?: string | null): GradeSpec | undefined { return grade || type || weight ? gradeSpec(grade, type, weight) : undefined; }
export function specGrade(spec?: OrderSpecs | null): string | null { return spec?.kind === 'grade' ? spec.grade || null : null; }
export function specType(spec?: OrderSpecs | null): string | null { return spec?.kind === 'grade' ? spec.type || null : null; }
export function specWeight(spec?: OrderSpecs | null): string | null { return spec?.kind === 'grade' ? spec.weight || null : null; }
/** The spec without its weight -- a weight belongs to one size, so a line moved to another size drops it. */
export function withoutWeight(spec?: OrderSpecs | null): OrderSpecs | undefined {
  if (!spec) return undefined;
  if (spec.kind !== 'grade' || !spec.weight) return spec;
  return optionSpec(spec.grade, spec.type);
}
export function specText(spec?:OrderSpecs|null, quantity?:number):string {
 if(!spec) return '';
 if(spec.kind==='drilled') return 'holes' in spec ? (spec.holes===1?'1 hole':`${spec.holes} holes`) : spec.drill==='half'?'Half drill':'Full drill';
 if(spec.kind==='grade') return [spec.type, spec.grade ? `Quality ${spec.grade}` : '', spec.weight ? weightText(spec.weight) : ''].filter(Boolean).join(' · ');
 if(spec.kind==='carat') return quantity ? `${quantity/spec.pcsPerCt} ct (1ct = ~${spec.pcsPerCt} pcs)` : `1ct = ~${spec.pcsPerCt} pcs`;
 if(spec.packing==='loose') return 'Loose packet';
 return `${spec.colorMode==='default'?'Default colors':`Custom colors: ${spec.colors.map(c=>c.name).join(', ')}`} · ${quantity ? `${quantity/spec.stonesPerStrip} strips × ` : ''}${spec.stonesPerStrip} stones${quantity?'':' per strip'}`;
}
export function specKey(spec?:OrderSpecs|null) {return JSON.stringify(spec || null);}
export function validSpecQuantity(spec:OrderSpecs|null|undefined, qty:number) {return Number.isSafeInteger(qty) && qty>0 && qty<=2147483647 && (!isRainbowStrip(spec) || (Number.isSafeInteger(spec.stonesPerStrip) && spec.stonesPerStrip>0 && qty%spec.stonesPerStrip===0)) && (spec?.kind!=='carat' || (Number.isSafeInteger(spec.pcsPerCt) && spec.pcsPerCt>0 && qty%spec.pcsPerCt===0));}

// Admin can save a line with no quantity yet (stored as 0, shown as
// "Qty to confirm") and fill it in later. Buyers always give a quantity.
export function validLineQuantity(spec:OrderSpecs|null|undefined, qty:number, allowQtyLater=false) {return (allowQtyLater && qty===0) || validSpecQuantity(spec,qty);}

export function quantityFactor(spec?:OrderSpecs|null){return isRainbowStrip(spec)?spec.stonesPerStrip:spec?.kind==='carat'?spec.pcsPerCt:1;}

