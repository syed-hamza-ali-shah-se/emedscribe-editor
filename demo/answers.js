// A made-up patient, and answers written by hand in place of the AI's.

export const VISIT_LINE = 'Comfortable and cooperative, alert x3. RRR, no murmur. Lungs clear. Trace edema.';

const file = (id, title, page, before, quote, after) => ({ id, kind: 'file', title, page, before, quote, after });
const chart = (id, title, quote) => ({ id, kind: 'chart', title, before: '', quote, after: '' });

export const SOURCES = Object.fromEntries([
  file('admit', 'Hospital record', 2, 'HISTORY OF PRESENT ILLNESS\n', '78 year old female brought in by ambulance on 12/04/2026 after a fall at home, with right hip pain and inability to bear weight.', '\nPast medical history: hypertension, atrial fibrillation, osteoporosis.'),
  file('xray', 'Hospital record', 5, 'IMAGING\nXR right hip 12/04/2026: ', 'Displaced right femoral neck fracture.', ' No other fracture seen.'),
  file('surgery', 'Hospital record', 11, 'OPERATIVE REPORT\n', 'Right hip hemiarthroplasty performed 12/05/2026 without complication.', '\nEstimated blood loss 200 mL.'),
  file('anemia', 'Hospital record', 18, 'PROGRESS NOTE 12/07/2026\n', 'Acute blood loss anemia, Hb 7.4, transfused one unit of packed red cells.', ' Hb 9.1 the next morning.'),
  file('discharge', 'Hospital record', 24, 'DISCHARGE SUMMARY\n', 'Discharged 12/10/2026 to skilled nursing facility in stable condition.', '\nFollow up with orthopedics in two weeks.'),
  file('apixaban', 'Hospital record', 25, 'DISCHARGE MEDICATIONS\n', 'Apixaban 5 mg twice daily, long term for atrial fibrillation.', ''),
  file('catheter', 'Hospital record', 24, 'DISCHARGE SUMMARY\n', 'Foley catheter removed 12/08/2026, voiding without difficulty.', ''),
  file('prior', 'PT evaluation', 1, 'PRIOR LEVEL OF FUNCTION\n', 'Walked independently with a cane. Independent with transfers and dressing. Lives with daughter.', ''),
  file('walking', 'PT evaluation', 2, 'CURRENT LEVEL\n', 'Gait: 20 feet with two-wheeled walker, moderate assistance. Sit to stand: minimal assistance.', ''),
  file('wbat', 'PT evaluation', 1, 'PRECAUTIONS\n', 'Weight bearing as tolerated, right leg. Posterior hip precautions.', ''),
  file('dressing', 'OT evaluation', 1, 'CURRENT LEVEL\n', 'Lower body dressing: maximal assistance. Upper body dressing: set-up.', ''),
  file('goal', 'PT evaluation', 3, 'DISCHARGE PLAN\n', 'Patient plans to return home with daughter.', ''),
  chart('c_resident', 'PCC chart, resident', 'Maria Example, Sunrise Demo Center'),
  chart('c_meds', 'PCC chart, medications', 'Apixaban 5 mg tablet, twice daily\nMetoprolol succinate 50 mg tablet, daily\nAcetaminophen 1,000 mg, three times daily'),
  chart('c_allergies', 'PCC chart, allergies', 'Penicillin (rash)'),
  chart('c_vitals', 'PCC chart, vitals', 'BP 128/74, pulse 76, temperature 98.2 F, oxygen 96% on room air'),
  chart('c_orders', 'PCC chart, orders', 'PT evaluate and treat. OT evaluate and treat.'),
  { id: 'visit', kind: 'visit', title: 'What the doctor typed', before: '', quote: VISIT_LINE, after: '' },
].map(source => [source.id, source]));

const from = id => ({ id, kind: SOURCES[id].kind });
const part = (text, id) => ({ text, source: id ? from(id) : null });

const FROM_RECORDS = {
  patient: { value: 'Maria Example', source: from('c_resident') },
  facility: { value: 'Sunrise Demo Center', source: from('c_resident') },
  visit_date: { value: '12/20/2026' },
  provider: { value: 'Dr. Demo' },
  main_problem: { value: 'Right femoral neck fracture, status post hemiarthroplasty', source: from('surgery') },
  hospital_course: {
    parts: [
      part('Maria Example is a 78 year old female who was brought to the hospital on 12/04/2026 after a fall at home, with right hip pain.', 'admit'),
      part(' '),
      part('X-ray showed a displaced right femoral neck fracture.', 'xray'),
      part(' '),
      part('She had a right hip hemiarthroplasty on 12/05/2026 without complication.', 'surgery'),
      part(' '),
      part('Her stay was complicated by acute blood loss anemia, and she received one unit of red cells.', 'anemia'),
      part(' '),
      part('She was discharged to the nursing facility on 12/10/2026 in stable condition.', 'discharge'),
    ],
  },
  walking_before: { value: 'Independent, cane', source: from('prior') },
  walking_now: { value: '20 feet, two-wheeled walker, moderate assistance', source: from('walking') },
  transfers_before: { value: 'Independent', source: from('prior') },
  transfers_now: { value: 'Minimal assistance', source: from('walking') },
  dressing_before: { value: 'Independent', source: from('prior') },
  dressing_now: { value: 'Lower body: maximal assistance\nUpper body: set-up', source: from('dressing') },
  weight_bearing: { value: 'As tolerated', source: from('wbat') },
  therapies: { value: ['PT', 'OT'], source: from('c_orders') },
  medications: { value: SOURCES.c_meds.quote, source: from('c_meds') },
  allergies: { value: 'Penicillin (rash)', source: from('c_allergies') },
  vitals: { value: SOURCES.c_vitals.quote, source: from('c_vitals') },
  catheter: { value: false, source: from('catheter') },
  assessment: {
    parts: [
      part('Impaired mobility and self-care after right hip hemiarthroplasty,', 'surgery'),
      part(' '),
      part('now walking 20 feet with moderate assistance.', 'walking'),
    ],
  },
  // Not one of the field's choices, so it must stay blank.
  rehab_potential: { value: 'Very good', source: from('walking') },
  goal: { value: 'Home with family', source: from('goal') },
  blood_thinner: { value: 'Apixaban 5 mg twice daily, long term', source: from('apixaban') },
  surgery_date: { value: '12/05/2026', source: from('surgery') },
};

// Word matching, only so the box can be tried without the AI.
const VISIT_WORDS = [
  ['general', 'Cooperative', /\bcooperative\b/i],
  ['general', 'Comfortable', /\bcomfortable\b/i],
  ['general', 'Confused', /\bconfused\b/i],
  ['general', 'Lethargic', /\blethargic\b/i],
  ['general', 'Agitated', /\bagitated\b/i],
  ['orientation', 'Alert x1', /\bx ?1\b/i],
  ['orientation', 'Alert x2', /\bx ?2\b/i],
  ['orientation', 'Alert x3', /\bx ?3\b/i],
  ['orientation', 'Alert x4', /\bx ?4\b/i],
  ['heart', 'Regular rate and rhythm', /\brrr\b|\bregular rate\b/i],
  ['heart', 'Irregular', /\birregular\b/i],
  ['heart', 'No murmur', /\bno murmurs?\b/i],
  ['heart', 'Murmur', /(?<!\bno )\bmurmurs?\b/i],
  ['lungs', 'Clear', /\blungs (are )?clear\b|\bctab?\b/i],
  ['lungs', 'Wheezes', /(?<!\bno )\bwheez/i],
  ['lungs', 'Crackles', /(?<!\bno )\bcrackles\b/i],
  ['swelling', 'None', /\bno (edema|swelling)\b/i],
  ['swelling', 'Trace', /\btrace (edema|swelling)\b/i],
  ['swelling', '1+', /\b1\+/],
  ['swelling', '2+', /\b2\+/],
  ['swelling', '3+', /\b3\+/],
];
const SINGLE_CHOICE = new Set(['orientation', 'lungs', 'swelling']);

function fromVisit(line) {
  const answers = {};
  for (const [key, choice, pattern] of VISIT_WORDS) {
    if (!pattern.test(line)) continue;
    if (SINGLE_CHOICE.has(key)) answers[key] ??= { value: choice, source: from('visit') };
    else (answers[key] ??= { value: [], source: from('visit') }).value.push(choice);
  }
  return answers;
}

export const answersFor = line => ({ ...FROM_RECORDS, ...fromVisit(line) });
