'use strict';
/**
 * categories.js — Wild IQ: animal-facts topics in 10 groups (owner, 2026-12-22: the channel moved from life hacks to
 * animal facts for a worldwide audience). A group is a "category": the owner turns it on/off and weights it on
 * Settings → Categories. Inside a group the robot rotates through `topics` and never repeats a done topic (topics.js).
 *
 * style: top10 (every long video is a numbered list: "10 Ocean Animals With Unbelievable Superpowers")
 * mood:  calm | curious | warm | serious  (voice tone)
 * no:    group number, only for recognition
 * care:  extra safety note for this group, sent to the AI with the topic (lib/safety.js enforces the rules in code)
 * sensitive: true = starts OFF (owner turns it on).
 * myths: true = this group may show a famous animal myth, only clearly labelled "Myth busted" with the real fact.
 *
 * Weights: groups whose animals are easy to find in free wildlife footage (big cats, ocean, birds, cute babies) are up;
 * groups that need rare or tiny animals on film are a little lower. Saved Settings → Categories weights override these.
 * The internal field names (research "hacks", "hack swap") are kept from the copied engine: on this channel one
 * "hack" = one list item = one animal or one fact.
 */
const G = (no, id, label, desc, topics, extra = {}) => ({ no, id, label, desc, style: 'top10', mood: 'curious', weight: 1.0, topics, example: `10 ${label} Facts That Will Surprise You`, ...extra });

const WILD = 'Wild animals: never suggest touching, feeding, chasing, taking selfies with or keeping a wild animal; show respect and distance.';

const CATEGORIES = [
  G(1, 'ocean', 'Ocean Creatures', 'Sharks, whales, octopuses and the strange life of the deep sea.', ['Octopus superpowers', 'Shark senses and facts', 'Blue whale records', 'Deep sea creatures', 'Smartest ocean animals', 'Dolphin intelligence', 'Sea turtle journeys', 'Jellyfish facts', 'Ocean animals that glow', 'Orca facts', 'Strange fish of the ocean', 'Coral reef animals', 'Seahorse facts', 'Penguin life'], { weight: 1.6, care: `${WILD} Jellyfish stings and shark bites: no home remedies, "get medical help"; never "pee on a sting".` }),
  G(2, 'predators', 'Predators & Hunters', 'How lions, tigers, wolves and eagles hunt and survive.', ['How lions hunt', 'Tiger facts', 'Cheetah speed', 'Wolf pack life', 'Leopard facts', 'Crocodile facts', 'Polar bear facts', 'Jaguar bite force', 'Birds of prey', 'Snow leopard facts', 'Hyena facts', 'Grizzly bear facts', 'Komodo dragon facts'], { weight: 1.6, care: `${WILD} Hunting is told as nature, without gore: no blood, no kill close-ups, no suffering described in detail.` }),
  G(3, 'versus', 'Animal Matchups', 'Who would win? Real facts compared side by side.', ['Lion vs tiger', 'Gorilla vs grizzly bear', 'Shark vs orca', 'Eagle vs hawk', 'Cheetah vs greyhound', 'Crocodile vs alligator', 'Wolf vs dog', 'Elephant vs rhino', 'Python vs anaconda', 'Hippo vs rhino', 'Leopard vs jaguar', 'Honey badger vs everything'], { weight: 1.3, care: `${WILD} Compare real measured facts (size, speed, bite force, weight, senses). Never stage or describe an animal fight as entertainment; say plainly that in the wild they rarely meet or fight.` }),
  G(4, 'records', 'Animal Records', 'The fastest, biggest, strongest and longest-living animals.', ['Fastest animals on Earth', 'Biggest animals ever', 'Strongest animals for their size', 'Longest living animals', 'Smallest animals', 'Loudest animals', 'Animals with the best eyesight', 'Highest jumping animals', 'Deepest diving animals', 'Animals that live without water', 'Tallest animals', 'Longest migrations'], { weight: 1.4, care: `${WILD} Records only from reliable sources (zoos, universities, Guinness, wildlife bodies); say "about" for estimates.` }),
  G(5, 'birds', 'Amazing Birds', 'Parrots, owls, eagles and the clever tricks of birds.', ['Owl facts', 'Smartest birds', 'Parrot facts', 'Hummingbird facts', 'Eagle eyesight', 'Crow intelligence', 'Flamingo facts', 'Peregrine falcon speed', 'Birds that cannot fly', 'Bird migration', 'Penguin facts', 'Peacock facts'], { weight: 1.3, care: `${WILD} No advice to take eggs or chicks from nests or to keep wild birds.` }),
  G(6, 'bugs', 'Insects & Small Creatures', 'Ants, bees, spiders and the tiny animals that run the world.', ['Ant colony facts', 'Honey bee facts', 'Butterfly facts', 'Spider facts', 'Dragonfly facts', 'Insects with superpowers', 'Firefly facts', 'Praying mantis facts', 'Tardigrade facts', 'Termite mounds', 'Beetle facts', 'Snail facts'], { weight: 0.9, care: `${WILD} Stings and bites (bees, spiders, scorpions): no home remedies; allergic reaction = call emergency services.` }),
  G(7, 'behaviour', 'Strange Animal Behaviours', 'Why animals do the weird things they do, and the myths about them.', ['Why cats purr', 'Why dogs tilt their heads', 'Animals that sleep standing up', 'Animals that play dead', 'Why birds sing in the morning', 'Animals that change colour', 'How animals communicate', 'Animals that use tools', 'Why zebras have stripes', 'Animal myths that are not true', 'Animals that hibernate', 'How animals find their way home'], { weight: 1.2, myths: true, care: `${WILD} A famous animal myth (goldfish 3-second memory, bulls hate red) may appear only clearly labelled "Myth busted" with the real fact.` }),
  G(8, 'cute', 'Baby Animals & Pets', 'Cute baby animals, cats, dogs and the pets we love.', ['Baby animal facts', 'Cat facts', 'Dog facts', 'Panda facts', 'Koala facts', 'Red panda facts', 'Otter facts', 'Rabbit facts', 'Hamster facts', 'Puppy and kitten facts', 'Animals that hold hands', 'Animal mothers'], { weight: 1.5, care: `${WILD} Pets: no human foods that are toxic to pets (chocolate, grapes, onions, xylitol), no medicine or doses for pets ("ask a vet"), no buying wild animals as pets.` }),
  G(9, 'danger', 'Dangerous Animals', 'Venomous snakes, deadly frogs and the animals to respect.', ['Most venomous snakes', 'Most dangerous animals in the world', 'Poison dart frog facts', 'Box jellyfish facts', 'Scorpion facts', 'Hippo facts', 'King cobra facts', 'Blue-ringed octopus', 'Cassowary facts', 'Cape buffalo facts', 'Black mamba facts', 'Stonefish facts'], { weight: 1.1, care: `${WILD} Bites and stings: never "suck out the venom", no tourniquet, no cutting, no ice, no home remedy; the only advice is stay calm, keep still and call emergency services. No gore.` }),
  G(10, 'nature', 'Nature Wonders', 'Jungles, deserts, ice and the animals that live there.', ['Animals of the Amazon rainforest', 'Desert animals', 'Arctic animals', 'Animals of Africa', 'Animals of Australia', 'Animals of the Himalayas', 'Night animals', 'Cave animals', 'Animals of the savanna', 'Island animals', 'Animals that live in trees', 'Animals of the Galapagos'], { weight: 1.2, care: `${WILD} Only real animals of that place; say when a species is endangered, without fear words.` }),
];

const byId = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[0];

// The channel's playlists: one per group (the group's own name). Rename here and on YouTube together.
const PLAYLISTS = CATEGORIES.map((c) => c.label);
/** The group's fixed playlist; unknown group = '' (the caller keeps its own name) */
const playlistOf = (id) => (CATEGORIES.some((c) => c.id === id) ? byId(id).label : '');
// Voice tones (voice.js moodTag, render). Never a scary tone on this channel.
const MOODS = ['calm', 'serious', 'epic', 'curious', 'suspense', 'horror', 'dark', 'tech'];

/** Groups that start OFF (sensitive) — DEFAULT_SETTINGS and the dashboard use this */
const startsOn = (c) => !c.special && !c.sensitive;

/**
 * Pick today's group: settings (on/off + weight) and analytics weights, skipping the last 2 groups used.
 * boost: { <id>: factor } (kept for the old callers; this channel has no calendar boosts).
 */
function chooseCategory(settingsCats = {}, learned = {}, recent = [], boost = {}) {
  const avoid = new Set(recent.slice(0, 2));
  const pool = CATEGORIES.filter((c) => !c.special && (settingsCats[c.id]?.on ?? startsOn(c)) && !avoid.has(c.id))
    .map((c) => {
      const base = settingsCats[c.id]?.weight ?? c.weight;
      const b = Number(boost[c.id]) || 0;
      return { c, w: (b ? Math.max(base, 0.5) * b : base) * (learned[c.id] ?? 1) };
    })
    .filter((p) => p.w > 0);
  if (!pool.length) return CATEGORIES.find((c) => startsOn(c) && c.weight > 0) || CATEGORIES[0];
  const total = pool.reduce((s, p) => s + p.w, 0);
  let r = Math.random() * total;
  for (const p of pool) {
    r -= p.w;
    if (r <= 0) return p.c;
  }
  return pool[pool.length - 1].c;
}

const normTopic = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/**
 * The next topic of a group: the first one in the owner's order that is not done yet (doneTopics = the `topic` of
 * every made video). All done = the round starts again from the first (a new video on an old topic is still a new
 * video with its own facts; topics.js tells the AI which facts were already shown).
 */
function nextTopic(cat, doneTopics = []) {
  const done = new Set((doneTopics || []).map(normTopic));
  const list = cat?.topics || [];
  return list.find((t) => !done.has(normTopic(t))) || list[0] || cat?.label || '';
}

const TOPIC_COUNT = CATEGORIES.reduce((n, c) => n + c.topics.length, 0);

module.exports = { CATEGORIES, MOODS, byId, chooseCategory, PLAYLISTS, playlistOf, startsOn, nextTopic, normTopic, TOPIC_COUNT };
