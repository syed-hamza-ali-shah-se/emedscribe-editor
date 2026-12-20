import { BLANK } from '../src/document/values.js';

const text = (value, ...marks) => ({ type: 'text', text: value, ...(marks.length ? { marks } : {}) });
const bold = value => text(value, { type: 'bold' });
const p = (...content) => ({ type: 'paragraph', content });
const h = (level, value, attrs = {}) => ({ type: 'heading', attrs: { level, ...attrs }, content: [text(value)] });
const list = (type, ...items) => ({ type, content: items.map(item => ({ type: 'listItem', content: [item] })) });
const cell = (type, ...content) => ({ type, content: [p(...content)] });
const row = (type, ...cells) => ({ type: 'tableRow', content: cells.map(content => cell(type, ...[].concat(content))) });
const table = (...rows) => ({ type: 'table', content: rows });

const FIELDS = {
  patient: { label: 'Patient' },
  facility: { label: 'Facility' },
  visit_date: { label: 'Date of visit', kind: 'date' },
  provider: { label: 'Provider' },
  main_problem: { label: 'Main problem' },
  hospital_course: { label: 'Hospital course', instruction: 'One paragraph, at most 6 sentences, in order of time.' },
  walking_before: { label: 'Walking before' },
  walking_now: { label: 'Walking now' },
  transfers_before: { label: 'Transfers before' },
  transfers_now: { label: 'Transfers now' },
  dressing_before: { label: 'Dressing before' },
  dressing_now: { label: 'Dressing now' },
  weight_bearing: { label: 'Weight bearing', kind: 'select', options: ['Full', 'As tolerated', 'Partial', 'Toe touch', 'None'] },
  therapies: { label: 'Therapies', kind: 'multiselect', options: ['PT', 'OT', 'ST'] },
  medications: { label: 'Medications' },
  allergies: { label: 'Allergies' },
  vitals: { label: 'Vitals' },
  general: { label: 'General', kind: 'multiselect', options: ['Cooperative', 'Comfortable', 'Confused', 'Lethargic', 'Agitated'] },
  orientation: { label: 'Orientation', kind: 'select', options: ['Alert x1', 'Alert x2', 'Alert x3', 'Alert x4'] },
  heart: { label: 'Heart', kind: 'multiselect', options: ['Regular rate and rhythm', 'Irregular', 'Murmur', 'No murmur'] },
  lungs: { label: 'Lungs', kind: 'select', options: ['Clear', 'Wheezes', 'Crackles', 'Decreased'] },
  swelling: { label: 'Swelling', kind: 'select', options: ['None', 'Trace', '1+', '2+', '3+'] },
  sensation: { label: 'Sensation', kind: 'multiselect', options: ['Intact', 'Reduced on the left', 'Reduced on the right', 'Not tested'] },
  catheter: { label: 'Foley catheter', kind: 'checkbox' },
  feeding_tube: { label: 'Feeding tube', kind: 'checkbox' },
  trach: { label: 'Tracheostomy', kind: 'checkbox' },
  assessment: { label: 'Assessment' },
  rehab_potential: { label: 'Rehab potential', kind: 'select', options: ['Poor', 'Fair', 'Good', 'Excellent'] },
  goal: { label: 'Discharge goal', kind: 'select', options: ['Home alone', 'Home with family', 'Assisted living', 'Long-term care'] },
  // Not in the template: to be added from the toolbar.
  blood_thinner: { label: 'Blood thinner', instruction: 'Name, dose and until when.' },
  surgery_date: { label: 'Surgery date', kind: 'date' },
};

const attrsOf = key => ({ key, kind: 'text', options: [], default: BLANK, instruction: null, ...FIELDS[key] });
const f = key => ({ type: 'variable', attrs: attrsOf(key) });

export const FIELD_LIBRARY = Object.keys(FIELDS).map(attrsOf);

// The server gives every template line an id that never changes.
const withIds = blocks => blocks.map((block, i) => ({ ...block, attrs: { ...block.attrs, blockId: `demo-${i}` } }));

export const TEMPLATE = {
  type: 'doc',
  content: withIds([
    h(1, 'Initial rehabilitation consult', { textAlign: 'center' }),
    table(
      row('tableCell', [bold('Patient: '), f('patient')], [bold('Date of visit: '), f('visit_date')]),
      row('tableCell', [bold('Facility: '), f('facility')], [bold('Provider: '), f('provider')]),
    ),
    h(2, 'Main problem'),
    p(f('main_problem')),
    h(2, 'Hospital course'),
    p(f('hospital_course')),
    h(2, 'Function'),
    table(
      row('tableHeader', bold('Activity'), bold('Before admission'), bold('Now')),
      row('tableCell', text('Walking'), f('walking_before'), f('walking_now')),
      row('tableCell', text('Transfers'), f('transfers_before'), f('transfers_now')),
      row('tableCell', text('Dressing'), f('dressing_before'), f('dressing_now')),
    ),
    p(bold('Weight bearing: '), f('weight_bearing')),
    p(bold('Therapies: '), f('therapies')),
    h(2, 'Medications'),
    p(f('medications')),
    p(bold('Allergies: '), f('allergies')),
    p(bold('Vitals: '), f('vitals')),
    h(2, 'Exam today'),
    list('bulletList',
      p(bold('General: '), f('general')),
      p(bold('Orientation: '), f('orientation')),
      p(bold('Heart: '), f('heart')),
      p(bold('Lungs: '), f('lungs')),
      p(bold('Swelling: '), f('swelling')),
      p(bold('Sensation: '), f('sensation')),
    ),
    p(f('catheter'), text(' Foley catheter    '), f('feeding_tube'), text(' Feeding tube    '), f('trach'), text(' Tracheostomy')),
    h(2, 'Assessment and plan'),
    list('orderedList',
      p(f('assessment')),
      p(text('Continue therapy as ordered. '), text('Fall precautions.', { type: 'highlight', attrs: { color: '#fef08a' } })),
      p(bold('Pain plan: '), text(BLANK)),
    ),
    p(bold('Rehab potential: '), f('rehab_potential')),
    p(bold('Discharge goal: '), f('goal')),
  ]),
};
