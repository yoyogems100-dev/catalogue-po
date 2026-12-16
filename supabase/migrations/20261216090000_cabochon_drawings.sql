-- Cabochon (pota) shapes get their own smooth-dome line drawings
-- (lib/three-view.ts: '<outline>-cabochon') in place of the faceted
-- round/oval/pear/... drawings they borrowed. Only icon_key changes, and only
-- on the shapes named here; repeat-safe.
begin;

update shapes s set icon_key = v.icon_key
from (values
  (40,  'Cabochon',                 'round-cabochon'),
  (113, 'Round Pota',               'round-cabochon'),
  (67,  'Oval Cabochon (Pota)',     'oval-cabochon'),
  (101, 'Pear Cabochon (Pota)',     'pear-cabochon'),
  (110, 'Marquise Cabochon (Pota)', 'marquise-cabochon'),
  (94,  'Cabochon Heart',           'heart-cabochon'),
  (47,  'Cushion Cabochon',         'cushion-cabochon')
) as v(id, name, icon_key)
where s.id = v.id and s.name = v.name and s.icon_key is distinct from v.icon_key;

commit;
