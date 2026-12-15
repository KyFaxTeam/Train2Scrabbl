import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// RTDB Rules have no numChildren(): explicit bounded ledgers prove counts without it.
export function makeChallengeRules(start = Date.parse('2026-10-30T20:00:00+01:00'), end = Date.parse('2026-11-08T23:59:59.999+01:00')) {
  const all = (...terms) => terms.flat().map(term => `(${term})`).join(' && ');
  const integer = value => `${value}.isNumber() && ${value}.val() % 1 == 0`;
  const pCount = "newData.child('lotCount').val()";
  const oldCount = "data.child('lotCount').val()";
  const active = `now >= ${start} && now <= ${end}`;
  const midnight = '(now + 3600000 - (now + 3600000) % 86400000 - 3600000)';
  const ledgerChecks = [];
  for (let index = 0; index < 9; index++) {
    ledgerChecks.push(`newData.child('admissionCount').val() > ${index} ? newData.child('admissionOrder/${index}').isString() && newData.child('participants').child(newData.child('admissionOrder/${index}').val()).child('admissionIndex').val() == ${index} : !newData.child('admissionOrder/${index}').exists()`);
    ledgerChecks.push(`newData.child('completerCount').isNumber() && newData.child('completerCount').val() > ${index} ? newData.child('completers/${index}').isString() && newData.child('participants').child(newData.child('completers/${index}').val()).child('completionOrder').val() == ${index + 1} && newData.child('participants').child(newData.child('completers/${index}').val()).child('lotCount').val() == 125 : !newData.child('completers/${index}').exists()`);
    ledgerChecks.push(`newData.child('finisherCount').val() > ${index} ? newData.child('finishers/${index}').isString() && newData.child('participants').child(newData.child('finishers/${index}').val()).child('finishOrder').val() == ${index + 1} && newData.child('participants').child(newData.child('finishers/${index}').val()).child('lotCount').val() == 125 : !newData.child('finishers/${index}').exists()`);
  }
  const proofChecks = [];
  for (let lot = 1; lot <= 125; lot++) {
    proofChecks.push(`${pCount} >= ${lot} ? newData.child('validatedBatches/${lot - 1}').val() == ${lot} && newData.child('validationTimes/${lot}').isNumber() : !newData.child('validatedBatches/${lot - 1}').exists() && !newData.child('validationTimes/${lot}').exists()`);
  }
  const transition = all(
    `${pCount} == ${oldCount} + 1`, active,
    "data.child('reservation/batchNumber').val() == newData.child('lotCount').val()",
    "data.child('reservation/expiresAt').val() >= now",
    "newData.child('lastValidatedAt').val() >= now - 30000 && newData.child('lastValidatedAt').val() <= now + 30000",
    `${pCount} <= 8 || data.child('validationTimes').child('' + (${pCount} - 8)).val() <= now - 3600000`,
    `${pCount} <= 48 || data.child('validationTimes').child('' + (${pCount} - 48)).val() < ${midnight}`,
  );
  const sameOrNew = "data.exists() ? newData.val() == data.val() : ";
  const participant = {
    '.validate': all(
      "newData.hasChildren(['slug','displayName','joinedAt','admissionIndex','lotCount','currentBatch','lastValidatedAt','prizeEligible'])",
      "$slug.matches(/^[A-Z0-9_]{1,60}$/) && !$slug.matches(/^B_*A_*D_*O$/)",
      "newData.parent().parent().child('admissionOrder').child('' + newData.child('admissionIndex').val()).val() == $slug",
      `!data.exists() ? ${pCount} == 0 : (${pCount} == ${oldCount} || (${transition}))`,
      `${pCount} == 125 ? newData.hasChildren(['finishedAt','finishOrder']) : !newData.child('finishedAt').exists() && !newData.child('finishOrder').exists()`,
      // A complete challenge (125 lots + empty training) is recorded once and never removed.
      "newData.child('completedAt').exists() == newData.child('completionOrder').exists()",
      "!data.child('completionOrder').exists() || (newData.child('completionOrder').val() == data.child('completionOrder').val() && newData.child('completedAt').val() == data.child('completedAt').val())",
      proofChecks,
    ),
    slug: { '.validate': "newData.val() == $slug" },
    displayName: { '.validate': all("newData.isString() && newData.val().length > 0 && newData.val().length <= 60", "!newData.val().matches(/^B[^A-Z0-9]*A[^A-Z0-9]*D[^A-Z0-9]*O$/i)", "!data.exists() || newData.val() == data.val()") },
    joinedAt: { '.validate': `${sameOrNew} newData.isNumber() && now < ${end} && newData.val() >= now - 30000 && newData.val() <= now + 30000 && newData.val() < ${end}` },
    admissionIndex: { '.validate': all(integer('newData'), 'newData.val() >= 0 && newData.val() < 9', '!data.exists() || newData.val() == data.val()') },
    lotCount: { '.validate': all(integer('newData'), 'newData.val() >= 0 && newData.val() <= 125', 'data.exists() ? newData.val() == data.val() || newData.val() == data.val() + 1 : newData.val() == 0') },
    currentBatch: { '.validate': "newData.val() == (newData.parent().child('lotCount').val() < 125 ? newData.parent().child('lotCount').val() : 124)" },
    lastValidatedAt: { '.validate': "newData.val() == (newData.parent().child('lotCount').val() == 0 ? 0 : newData.parent().child('validationTimes').child('' + newData.parent().child('lotCount').val()).val())" },
    prizeEligible: { '.validate': 'newData.val() == true' },
    validatedBatches: {
      '$index': { '.validate': all('newData.isNumber()', `${sameOrNew} $index == '' + (newData.parent().parent().child('lotCount').val() - 1) && newData.val() == newData.parent().parent().child('lotCount').val() && newData.parent().parent().child('lotCount').val() == data.parent().parent().child('lotCount').val() + 1`) },
    },
    validationTimes: {
      '$lot': { '.validate': all('newData.isNumber()', `${sameOrNew} $lot == '' + newData.parent().parent().child('lotCount').val() && newData.parent().parent().child('lotCount').val() == data.parent().parent().child('lotCount').val() + 1 && newData.val() >= ${start} && newData.val() <= ${end} && newData.val() >= now - 30000 && newData.val() <= now + 30000`) },
    },
    reservation: {
      '.validate': all("newData.hasChildren(['batchNumber','expiresAt'])", "newData.child('batchNumber').val() == newData.parent().child('lotCount').val() + 1 && newData.parent().child('lotCount').val() < 125", `(newData.child('batchNumber').val() == data.child('batchNumber').val() && newData.child('expiresAt').val() == data.child('expiresAt').val()) || (${active} && newData.child('expiresAt').isNumber() && newData.child('expiresAt').val() >= now + 1770000 && newData.child('expiresAt').val() <= now + 1830000)`),
      batchNumber: { '.validate': 'newData.isNumber()' }, expiresAt: { '.validate': 'newData.isNumber()' }, '$other': { '.validate': false },
    },
    finishedAt: { '.validate': all("newData.parent().child('lotCount').val() == 125 && newData.val() == newData.parent().child('lastValidatedAt').val()", '!data.exists() || newData.val() == data.val()') },
    finishOrder: { '.validate': all(integer('newData'), 'newData.val() >= 1 && newData.val() <= 9', "newData.parent().parent().parent().child('finishers').child('' + (newData.val() - 1)).val() == $slug", '!data.exists() || newData.val() == data.val()') },
    completedAt: { '.validate': all("newData.isNumber() && newData.parent().child('lotCount').val() == 125", `data.exists() ? newData.val() == data.val() : (now >= ${start} && newData.parent().child('finishedAt').val() <= ${end} && newData.val() >= now - 30000 && newData.val() <= now + 30000 && newData.val() >= newData.parent().child('finishedAt').val())`) },
    completionOrder: { '.validate': all(integer('newData'), 'newData.val() >= 1 && newData.val() <= 9', "newData.parent().parent().parent().child('completers').child('' + (newData.val() - 1)).val() == $slug", '!data.exists() || newData.val() == data.val()') },
    '$other': { '.validate': false },
  };
  const challenge = {
    '.write': 'newData.exists()',
    '.validate': all("newData.hasChildren(['admissionCount','finisherCount','admissionOrder','participants'])", "!data.child('completerCount').exists() || newData.child('completerCount').isNumber()", ledgerChecks),
    admissionCount: { '.validate': all(integer('newData'), 'newData.val() >= 1 && newData.val() <= 9', 'data.exists() ? newData.val() == data.val() || newData.val() == data.val() + 1 : newData.val() == 1') },
    finisherCount: { '.validate': all(integer('newData'), "newData.val() >= 0 && newData.val() <= newData.parent().child('admissionCount').val()", 'data.exists() ? newData.val() == data.val() || newData.val() == data.val() + 1 : newData.val() == 0') },
    admissionOrder: { '$index': { '.validate': all("$index.matches(/^[0-8]$/) && newData.isString()", `${sameOrNew} $index == '' + (newData.parent().parent().child('admissionCount').val() - 1) && (data.parent().parent().child('admissionCount').exists() ? newData.parent().parent().child('admissionCount').val() == data.parent().parent().child('admissionCount').val() + 1 : newData.parent().parent().child('admissionCount').val() == 1) && !data.parent().parent().child('participants').child(newData.val()).exists()`) } },
    finishers: { '$index': { '.validate': all("$index.matches(/^[0-8]$/) && newData.isString()", `${sameOrNew} $index == '' + (newData.parent().parent().child('finisherCount').val() - 1) && newData.parent().parent().child('finisherCount').val() == data.parent().parent().child('finisherCount').val() + 1 && data.parent().parent().child('participants').child(newData.val()).child('lotCount').val() == 124`) } },
    completerCount: { '.validate': all(integer('newData'), "newData.val() >= 0 && newData.val() <= newData.parent().child('finisherCount').val()", 'data.exists() ? newData.val() == data.val() || newData.val() == data.val() + 1 : newData.val() <= 1') },
    completers: { '$index': { '.validate': all("$index.matches(/^[0-8]$/) && newData.isString()", `${sameOrNew} $index == '' + (newData.parent().parent().child('completerCount').val() - 1) && newData.parent().parent().child('completerCount').val() == (data.parent().parent().child('completerCount').isNumber() ? data.parent().parent().child('completerCount').val() : 0) + 1 && newData.parent().parent().child('participants').child(newData.val()).child('lotCount').val() == 125 && !data.parent().parent().child('participants').child(newData.val()).child('completionOrder').exists()`) } },
    participants: { '$slug': participant },
    sessions: { '$slug': { '.validate': all("newData.parent().parent().child('participants').child($slug).exists()", "newData.hasChildren(['batchIndex','currentIndex','sessionWords','validationScore','lastSaved'])", "newData.child('batchIndex').isNumber() && newData.child('batchIndex').val() >= 0 && newData.child('batchIndex').val() < 125", "newData.child('currentIndex').isNumber() && newData.child('currentIndex').val() >= 0 && newData.child('currentIndex').val() <= 30", "newData.child('validationScore').isNumber() && newData.child('validationScore').val() >= 0 && newData.child('validationScore').val() <= 30") } },
    '$other': { '.validate': false },
  };
  const count = () => ({ '.validate': all(integer('newData'), 'newData.val() >= 0', `!data.exists() || newData.val() >= data.val()`) });
  const recent = 'newData.isNumber() && newData.val() <= now + 30000';
  const trainingParticipant = "root.child('verb_mastery/challenges/cap125-2026-10/participants').child($slug)";
  const trainingAccess = `now >= ${start} && (now <= ${end} || (${trainingParticipant}.child('lotCount').val() == 125 && ${trainingParticipant}.child('finishedAt').isNumber() && ${trainingParticipant}.child('finishedAt').val() <= ${end})) && ${trainingParticipant}.child('prizeEligible').val() == true`;
  const eligible = JSON.parse(readFileSync(new URL('../frontend_new/src/data/capTrainingVerbs.ts', import.meta.url), 'utf8').match(/new Set\((\[[^\n]+\])\)/)[1]);
  const eligiblePattern = Array.from({ length: Math.ceil(eligible.length / 500) }, (_, index) =>
    `$word.matches(/^(${eligible.slice(index * 500, (index + 1) * 500).join('|')})$/)`).join(' || ');
  const training = {
    '$slug': {
      '.validate': "newData.hasChildren(['cards'])",
      cards: {
      '$word': {
        '.write': `newData.exists() && ${trainingAccess}`,
        '.validate': all(
          "$word.matches(/^[A-Z]{2,20}$/)",
          eligiblePattern,
          "newData.hasChildren(['lot','addedAt','misses','lastMissedAt','reviews','hits','passes','revision'])",
          "newData.child('hits').val() <= newData.child('reviews').val()",
          `now <= ${end} || (data.exists() && newData.child('misses').val() == data.child('misses').val() && newData.child('lastMissedAt').val() == data.child('lastMissedAt').val() && (!data.child('clearedAt').exists() || newData.child('clearedAt').exists()))`,
          "newData.child('clearedAt').exists() ? !newData.parent().parent().child('pending').child($word).exists() && newData.child('hits').val() > 0 : newData.parent().parent().child('pending').child($word).val() == true",
          "!newData.child('clearedAt').exists() || (data.child('clearedAt').exists() && newData.child('clearedAt').val() == data.child('clearedAt').val()) || (data.exists() && newData.child('hits').val() == data.child('hits').val() + 1 && newData.child('reviews').val() == data.child('reviews').val() + 1 && newData.child('lastReviewedAt').val() == newData.child('clearedAt').val())",
        ),
        lot: { '.validate': all(integer('newData'), 'newData.val() >= 1 && newData.val() <= 125', '!data.exists() || newData.val() == data.val()') },
        revision: { '.validate': all(integer('newData'), 'data.parent().exists() ? newData.val() == (data.isNumber() ? data.val() : 0) + 1 : newData.val() == 0') },
        addedAt: { '.validate': all(recent, `newData.val() >= ${start}`, '!data.exists() || newData.val() == data.val()') },
        misses: { '.validate': all(integer('newData'), 'newData.val() >= 1', '!data.exists() || newData.val() >= data.val()') },
        lastMissedAt: { '.validate': all(recent, `newData.val() >= ${start}`, '!data.exists() || newData.val() >= data.val()') },
        reviews: count(), hits: count(), passes: count(),
        lastReviewedAt: { '.validate': recent },
        clearedAt: { '.validate': all(recent, "newData.val() >= newData.parent().child('lastMissedAt').val()") },
        '$other': { '.validate': false },
      },
      },
      pending: {
        '$word': {
          '.write': all(trainingAccess, "newData.parent().parent().child('cards').child($word).exists()", "newData.exists() ? newData.val() == true && !newData.parent().parent().child('cards').child($word).child('clearedAt').exists() : newData.parent().parent().child('cards').child($word).child('clearedAt').exists()"),
          '.validate': 'newData.val() == true',
        },
      },
      '$other': { '.validate': false },
    },
  };
  return { rules: { '.read': false, '.write': false, verb_mastery: { '.read': true, '$section': { '.write': "$section != 'challenges'" }, challenges: { '$edition': { '.write': "$edition != 'cap125-2026-10' && $edition != 'cap125-2026-10-training'" }, 'cap125-2026-10': challenge, 'cap125-2026-10-training': training } } } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL('../frontend_new/database.rules.json', import.meta.url), JSON.stringify(makeChallengeRules(), null, 2) + '\n');
}
