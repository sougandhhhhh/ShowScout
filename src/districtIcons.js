import alappuzha from '../assets/icons/alappuzha.svg?raw';
import ernakulam from '../assets/icons/ernakulam.svg?raw';
import idukki from '../assets/icons/idukki.svg?raw';
import kannur from '../assets/icons/kannur.svg?raw';
import kasaragod from '../assets/icons/kasaragod.svg?raw';
import kollam from '../assets/icons/kollam.svg?raw';
import kottayam from '../assets/icons/kottayam.svg?raw';
import kozhikode from '../assets/icons/kozhikode.svg?raw';
import malappuram from '../assets/icons/malappuram.svg?raw';
import palakkad from '../assets/icons/palakkad.svg?raw';
import pathanamthitta from '../assets/icons/pathanamthitta.svg?raw';
import thiruvananthapuram from '../assets/icons/thiruvananthapuram.svg?raw';
import thrissur from '../assets/icons/thrissur.svg?raw';
import wayanad from '../assets/icons/wayanad.svg?raw';

// The source icons are dark-ink line art. Swap the fixed ink for currentColor so
// each tile can take the theme ink or the district accent, and drop the
// per-file <style> so the card CSS owns the active (aqua) fill layer.
function toInlineIcon(svg) {
  return svg
    .replace(/<style>[\s\S]*?<\/style>\s*/g, '')
    .replaceAll('#474B54', 'currentColor')
    .replace(/\swidth="64"/, '')
    .replace(/\sheight="64"/, '')
    .replace('role="img"', 'aria-hidden="true"')
    .replace(/\saria-label="[^"]*"/, '')
    .trim();
}

const RAW_ICONS = {
  Alappuzha: alappuzha,
  Ernakulam: ernakulam,
  Idukki: idukki,
  Kannur: kannur,
  Kasaragod: kasaragod,
  Kollam: kollam,
  Kottayam: kottayam,
  Kozhikode: kozhikode,
  Malappuram: malappuram,
  Palakkad: palakkad,
  Pathanamthitta: pathanamthitta,
  Thiruvananthapuram: thiruvananthapuram,
  Thrissur: thrissur,
  Wayanad: wayanad,
};

export const DISTRICT_ICONS = Object.fromEntries(
  Object.entries(RAW_ICONS).map(([district, svg]) => [district, toInlineIcon(svg)]),
);
