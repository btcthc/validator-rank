// Nicknames: "Orange Falcon" from the address alone (SHA-256, no randomness), the same on every computer and in every
// language (no word is both a colour and an animal). 64 colours × 128 animals = 8 192 names; two validators may rarely share one, the license number and the
// address tell them apart.
import { createHash } from 'node:crypto';

const ADJ = ['Amber', 'Arctic', 'Ashen', 'Azure', 'Black', 'Blue', 'Bold', 'Brass', 'Bright', 'Bronze', 'Calm', 'Cedar',
  'Cobalt', 'Copper', 'Coral', 'Crimson', 'Crystal', 'Dawn', 'Desert', 'Dusky', 'Ember', 'Emerald', 'Frost', 'Gentle',
  'Ghost', 'Golden', 'Granite', 'Green', 'Grey', 'Hidden', 'Indigo', 'Iron', 'Ivory', 'Jade', 'Lunar', 'Marble',
  'Midnight', 'Misty', 'Noble', 'Ochre', 'Olive', 'Onyx', 'Orange', 'Pearl', 'Polar', 'Proud', 'Quiet', 'Rapid',
  'Red', 'Royal', 'Ruby', 'Rusty', 'Sable', 'Scarlet', 'Silent', 'Silver', 'Solar', 'Steady', 'Steel', 'Storm',
  'Swift', 'Teal', 'Violet', 'White'];
const NOUN = ['Albatross', 'Antelope', 'Badger', 'Barracuda', 'Bear', 'Beaver', 'Bison', 'Boar', 'Buffalo', 'Camel',
  'Caracal', 'Cheetah', 'Cobra', 'Condor', 'Cougar', 'Coyote', 'Crane', 'Crow', 'Deer', 'Dingo', 'Dolphin', 'Dove',
  'Dragon', 'Eagle', 'Egret', 'Elk', 'Falcon', 'Ferret', 'Finch', 'Fox', 'Gazelle', 'Gecko', 'Gibbon', 'Goose',
  'Gorilla', 'Griffin', 'Grouse', 'Gull', 'Hare', 'Harrier', 'Hawk', 'Hedgehog', 'Heron', 'Hornet', 'Husky', 'Ibex',
  'Ibis', 'Iguana', 'Impala', 'Jackal', 'Jaguar', 'Jay', 'Kestrel', 'Kingfisher', 'Kite', 'Koala', 'Kraken', 'Lark',
  'Lemur', 'Leopard', 'Lion', 'Llama', 'Lynx', 'Macaw', 'Magpie', 'Mako', 'Mamba', 'Manta', 'Marlin', 'Marmot',
  'Marten', 'Merlin', 'Mink', 'Mole', 'Moose', 'Moth', 'Narwhal', 'Newt', 'Ocelot', 'Octopus', 'Orca', 'Oriole',
  'Osprey', 'Otter', 'Owl', 'Ox', 'Panda', 'Panther', 'Parrot', 'Pelican', 'Penguin', 'Petrel', 'Phoenix', 'Pike',
  'Puffin', 'Puma', 'Python', 'Quail', 'Rabbit', 'Raven', 'Ray', 'Robin', 'Salmon', 'Seal', 'Shark', 'Shrike',
  'Sparrow', 'Sphinx', 'Squid', 'Stag', 'Stork', 'Swan', 'Bobcat', 'Tapir', 'Tern', 'Tiger', 'Toucan', 'Trout',
  'Turtle', 'Viper', 'Vulture', 'Walrus', 'Weasel', 'Whale', 'Wolf', 'Wombat', 'Wren', 'Yak'];

const memo = new Map();

/** "Orange Falcon" for a trac1… address (lower case). */
export function nickname(address) {
  const a = String(address ?? '').trim().toLowerCase();
  if (!a) return '';
  let n = memo.get(a);
  if (!n) {
    const h = createHash('sha256').update('tracrank:nickname:v1:' + a).digest();
    n = `${ADJ[h[0] % ADJ.length]} ${NOUN[h.readUInt16BE(1) % NOUN.length]}`;
    if (memo.size > 20_000) memo.clear();
    memo.set(a, n);
  }
  return n;
}

export const WORDS = { adjectives: ADJ.length, nouns: NOUN.length };
