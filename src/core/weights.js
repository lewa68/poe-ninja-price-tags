// Насколько мод полезен и дорог. Считается по английскому тексту стата,
// поэтому не зависит от языка сайта. 0 — мусор, 10 — то, за что платят.

const RULES = [
  [/to level of all .*skills/i, 10],
  [/movement speed/i, 9],
  [/(attack|cast|skill) speed/i, 8],
  [/\bspirit\b/i, 8],
  [/gain #% of (damage|elemental damage|physical damage) as extra/i, 8],
  [/damage as extra/i, 7.5],
  [/critical (hit chance|damage bonus)/i, 7],
  [/rarity of items/i, 7],
  [/adds # to # .*damage/i, 6.5],
  [/#% increased .*damage/i, 6.5],
  [/more .*damage/i, 7],
  [/to maximum life/i, 7],
  [/increased maximum life/i, 7],
  [/maximum energy shield/i, 6],
  [/to maximum (fire|cold|lightning|chaos) resistance|to all maximum/i, 8],
  [/to all elemental resistances/i, 6],
  [/chaos resistance/i, 5.5],
  [/resistance/i, 5],
  [/additional (projectile|arrow|chain)/i, 8.5],
  [/penetrat/i, 6],
  [/presence|allies/i, 4],
  [/to all attributes/i, 4.5],
  [/to (strength|dexterity|intelligence)/i, 3.5],
  [/deflection|global defences|increased (armour|evasion)/i, 4.5],
  [/maximum mana/i, 4],
  [/mana regeneration/i, 3.5],
  [/accuracy/i, 3],
  [/cooldown recovery|area of effect|projectile speed|duration/i, 3.5],
  [/charm slot/i, 6],
  [/maximum quality/i, 2],
  [/(life|mana|energy shield) (regeneration|recharge|recoup)|leech/i, 2.5],
  [/gain # (life|mana) per enemy (killed|hit)|on kill/i, 2],
  [/stun|freeze buildup|ailment threshold|bleed|poison|ignite|shock|chill|daze/i, 2.5],
  [/flask|charm|charges/i, 2],
  [/thorns|light radius|attribute requirements|experience|reduced .* duration on you/i, 1],
];

export function modWeight(enText, build) {
  const t = String(enText || '');
  let w = 3;
  for (const [re, score] of RULES) if (re.test(t)) { w = score; break; }
  if (!build || !build.known) return w;
  const low = t.toLowerCase();
  const isSpellMod = /\bspell/.test(low); const isAttackMod = /\battack/.test(low);
  if (isSpellMod && !isAttackMod && build.attack && !build.spell) w *= 0.4;
  if (isAttackMod && !isSpellMod && build.spell && !build.attack) w *= 0.4;
  if (/\bminion/.test(low) && !build.minion) w *= 0.3;
  if (/\bminion/.test(low) && build.minion) w *= 1.3;
  const dmg = /damage|penetrat|skills/.test(low);
  if (dmg) {
    if (/\bphysical\b/.test(low)) w *= build.phys >= 25 ? 1.2 : (build.phys < 10 ? 0.5 : 1);
    if (/\bchaos\b/.test(low) && !/resistance/.test(low)) w *= build.chaos >= 25 ? 1.2 : (build.chaos < 10 ? 0.5 : 1);
    const el = low.match(/\b(fire|cold|lightning)\b/);
    if (el && !/resistance/.test(low)) {
      if (build.tags.has(el[1])) w *= 1.25;
      else if (build.ele < 10) w *= 0.5;
    }
    if (/\belemental\b/.test(low)) w *= build.ele >= 25 ? 1.2 : (build.ele < 10 ? 0.5 : 1);
    for (const tag of ['projectile', 'melee', 'bow', 'spear', 'crossbow', 'quarterstaff', 'mace', 'trap', 'totem']) {
      if (new RegExp(`\\b${tag}`).test(low) && build.tags.size && !build.tags.has(tag) && /skills|with /.test(low)) { w *= 0.7; break; }
    }
  }
  if (/maximum life/.test(low) && build.es > 0 && build.life < build.es * 0.25) w *= 0.5;
  if (/maximum energy shield/.test(low) && build.life > 0 && build.es < build.life * 0.15) w *= 0.5;
  return Math.round(w * 100) / 100;
}
