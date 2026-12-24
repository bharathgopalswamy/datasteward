import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { FakeImportWorker } from '../test/fakeImportWorker';
import { FakeWorker } from '../test/fakeWorker';

const NOW = () => new Date('2026-12-01T12:00:00Z');

function csvFile(text: string, name = 'inquiries.csv') {
  return new File([text], name, { type: 'text/csv' });
}

const SAMPLE = [
  'First Name,Last Name,Email Address,Mobile,Birthdate,Province,Postal Code,Last Modified,Notes',
  'Ava,MacDonald,ava.m@example.ca,(902) 555-0123,2003-05-14,NS,B2G 2W5,2026-01-01T00:00:00Z,x',
  'AVA,MacDonlad,ava.m@example.ca,9025550123,2003-05-14,Nova Scotia,b2g2w5,2026-11-01T00:00:00Z,y',
  'Liam,Okafor,liam at example.com,(506) 555-0101,2001-01-01,NB,E1C 4B2,2026-03-01T00:00:00Z,z',
].join('\r\n');

async function importSample() {
  const user = userEvent.setup();
  render(<App now={NOW} />);
  await user.upload(screen.getByLabelText('Choose a CSV file'), csvFile(SAMPLE));
  await screen.findByRole('navigation', { name: 'Sections' });
  return user;
}

describe('App', () => {
  it('starts on the import screen', () => {
    render(<App now={NOW} />);
    expect(screen.getByRole('heading', { name: 'Import a contact or applicant export' })).toBeInTheDocument();
  });

  it('imports a CSV, reports ignored columns and shows the quality overview', async () => {
    await importSample();
    expect(screen.getByText('Ignored columns: Notes')).toBeInTheDocument();
    expect(screen.getByText('inquiries.csv')).toBeInTheDocument();
    const records = screen.getByText('Records').parentElement!;
    expect(within(records).getByText('3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Apply 4 safe fixes/ })).toBeEnabled();
  });

  it('shows a clear error for a file it cannot read', async () => {
    const user = userEvent.setup();
    render(<App now={NOW} />);
    await user.upload(screen.getByLabelText('Choose a CSV file'), csvFile('colour,size\nred,10'));
    expect(await screen.findByRole('alert')).toHaveTextContent(/No name or email column/);
  });

  it('applies safe fixes, raises the score and logs the change', async () => {
    const user = await importSample();
    await user.click(screen.getByRole('button', { name: /Apply 4 safe fixes/ }));
    expect(screen.getByRole('button', { name: /Apply 0 safe fixes/ })).toBeDisabled();
    expect(screen.getByText(/since import/)).toHaveTextContent('+');

    await user.click(screen.getByRole('button', { name: /Audit log/ }));
    expect(screen.getByText('Applied 4 formatting fixes to 1 record')).toBeInTheDocument();
  });

  it('lets a reviewer edit a value that needs a person', async () => {
    const user = await importSample();
    await user.click(screen.getByRole('button', { name: /^Issues/ }));
    await user.selectOptions(screen.getByLabelText(/Rule/), 'email-invalid');

    const row = screen.getByRole('row', { name: /R0003/ });
    expect(within(row).getByText('needs a person')).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: 'Edit' }));
    const input = screen.getByLabelText('New Email for R0003');
    await user.clear(input);
    await user.type(input, 'liam@example.com');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByText('Nothing to show for this filter.')).toBeInTheDocument();
  });

  it('merges a duplicate group into the oldest record', async () => {
    const user = await importSample();
    await user.click(screen.getByRole('button', { name: /^Duplicates/ }));

    const editor = screen.getByRole('region', { name: 'Merge editor' });
    expect(within(editor).getByText(/same email/)).toBeInTheDocument();
    await user.click(within(editor).getByRole('button', { name: 'Merge into R0001' }));

    expect(screen.getByRole('heading', { name: 'No duplicates found' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Export/ }));
    expect(screen.getByRole('button', { name: /Cleaned records \(CSV, 2 rows\)/ })).toBeInTheDocument();
  });

  it('lets the reviewer pick which value survives', async () => {
    const user = await importSample();
    await user.click(screen.getByRole('button', { name: /^Duplicates/ }));
    // R0001's phone is proposed (same number, standard format); switch to R0002's and back again.
    await user.click(screen.getByLabelText('Use Phone from R0001'));
    await user.click(screen.getByLabelText('Use Phone from R0002'));
    await user.click(screen.getByRole('button', { name: 'Merge into R0001' }));
    await user.click(screen.getByRole('button', { name: /Audit log/ }));
    await user.click(screen.getByText(/field changes/));
    expect(screen.getByRole('cell', { name: 'R0002 (reviewer choice)' })).toBeInTheDocument();
  });

  it('keeps the standard spelling when the records hold the same value written differently', async () => {
    const user = await importSample();
    await user.click(screen.getByRole('button', { name: /^Duplicates/ }));
    const editor = screen.getByRole('region', { name: 'Merge editor' });
    // R0002 is newer but has "AVA", "9025550123", "Nova Scotia" and "b2g2w5".
    for (const field of ['First name', 'Phone', 'Province', 'Postal code']) {
      expect(within(editor).getByLabelText(`Use ${field} from R0001`)).toBeChecked();
      const row = within(editor).getByRole('rowheader', { name: field }).closest('tr')!;
      expect(row).toHaveTextContent('all agree');
      expect(row).toHaveTextContent('kept the standard format');
    }
    // A real difference still goes to the newest record, with no formatting note.
    const lastName = within(editor).getByRole('rowheader', { name: 'Last name' }).closest('tr')!;
    expect(within(editor).getByLabelText('Use Last name from R0002')).toBeChecked();
    expect(lastName).toHaveTextContent('most recently updated');
    expect(lastName).not.toHaveTextContent('kept the standard format');
  });

  it('shows field-level confidence, names likely typos and updates when the reviewer decides', async () => {
    const user = await importSample();
    await user.click(screen.getByRole('button', { name: /^Duplicates/ }));
    const editor = screen.getByRole('region', { name: 'Merge editor' });
    // Only the surname really differs: MacDonald (older) vs MacDonlad (newer, kept by newest-wins).
    expect(within(editor).getByRole('status')).toHaveTextContent('Merge confidence: low. Check this field before merging: Last name.');
    const lastName = within(editor).getByRole('rowheader', { name: 'Last name' }).closest('tr')!;
    expect(lastName).toHaveTextContent('low confidence · 1 of 2');
    expect(lastName).toHaveTextContent('MacDonald and MacDonlad are spelled almost the same: one may be a typo.');
    // Values written differently but meaning the same are high confidence.
    const phone = within(editor).getByRole('rowheader', { name: 'Phone' }).closest('tr')!;
    expect(phone).toHaveTextContent('high confidence · 2 of 2');

    await user.click(within(editor).getByLabelText('Use Last name from R0001'));
    expect(lastName).toHaveTextContent('reviewed · 1 of 2');
    expect(within(editor).getByRole('status')).toHaveTextContent('Merge confidence: high.');
  });

  it('records low-confidence values in the audit log', async () => {
    const user = await importSample();
    await user.click(screen.getByRole('button', { name: /^Duplicates/ }));
    await user.click(screen.getByRole('button', { name: 'Merge into R0001' }));
    await user.click(screen.getByRole('button', { name: /Audit log/ }));
    await user.click(screen.getByText(/field changes/));
    expect(screen.getByRole('cell', { name: 'R0002 (most recently updated; low confidence: 1 of 2 records)' })).toBeInTheDocument();
  });

  it('remembers "not the same person"', async () => {
    const user = await importSample();
    await user.click(screen.getByRole('button', { name: /^Duplicates/ }));
    await user.click(screen.getByRole('button', { name: 'Not the same person' }));
    expect(screen.getByRole('heading', { name: 'No duplicates found' })).toBeInTheDocument();
  });

  it('undoes safe fixes from the header button and marks the entry as undone', async () => {
    const user = await importSample();
    expect(screen.getByRole('button', { name: 'Undo (nothing to undo)' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /Apply 4 safe fixes/ }));
    await user.click(screen.getByRole('button', { name: 'Undo: Applied 4 formatting fixes to 1 record' }));
    expect(screen.getByRole('button', { name: /Apply 4 safe fixes/ })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: /Audit log/ }));
    expect(screen.getByText('Undid #2 (Applied 4 formatting fixes to 1 record)')).toBeInTheDocument();
    expect(screen.getByText('Undone by #3')).toBeInTheDocument();
  });

  it('undoes a merge with Ctrl+Z', async () => {
    const user = await importSample();
    await user.click(screen.getByRole('button', { name: /^Duplicates/ }));
    await user.click(screen.getByRole('button', { name: 'Merge into R0001' }));
    expect(screen.getByRole('heading', { name: 'No duplicates found' })).toBeInTheDocument();

    await user.keyboard('{Control>}z{/Control}');
    expect(screen.getByRole('region', { name: 'Merge editor' })).toBeInTheDocument();
  });

  it('redoes an undone change from the header button and shows it in the audit log', async () => {
    const user = await importSample();
    expect(screen.getByRole('button', { name: 'Redo (nothing to redo)' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /Apply 4 safe fixes/ }));
    await user.click(screen.getByRole('button', { name: /^Undo: Applied 4/ }));
    await user.click(screen.getByRole('button', { name: 'Redo: Applied 4 formatting fixes to 1 record' }));
    expect(screen.getByRole('button', { name: /Apply 0 safe fixes/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Redo (nothing to redo)' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Undo: Applied 4/ })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: /Audit log/ }));
    expect(screen.getByText('Redid #2 (Applied 4 formatting fixes to 1 record)')).toBeInTheDocument();
    expect(screen.getByText('Redone by #4')).toBeInTheDocument();
    expect(screen.queryByText(/^Undone by/)).not.toBeInTheDocument();
  });

  it('redoes a merge with Ctrl+Shift+Z and with Ctrl+Y', async () => {
    const user = await importSample();
    await user.click(screen.getByRole('button', { name: /^Duplicates/ }));
    await user.click(screen.getByRole('button', { name: 'Merge into R0001' }));

    await user.keyboard('{Control>}z{/Control}');
    expect(screen.getByRole('region', { name: 'Merge editor' })).toBeInTheDocument();
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    expect(screen.getByRole('heading', { name: 'No duplicates found' })).toBeInTheDocument();

    await user.keyboard('{Control>}z{/Control}');
    await user.keyboard('{Control>}y{/Control}');
    expect(screen.getByRole('heading', { name: 'No duplicates found' })).toBeInTheDocument();
  });

  it('forgets what could be redone once a new change is made', async () => {
    const user = await importSample();
    await user.click(screen.getByRole('button', { name: /^Duplicates/ }));
    await user.click(screen.getByRole('button', { name: 'Merge into R0001' }));
    await user.click(screen.getByRole('button', { name: /^Undo: Merged/ }));
    expect(screen.getByRole('button', { name: 'Redo: Merged R0002 into R0001' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Not the same person' }));
    expect(screen.getByRole('button', { name: 'Redo (nothing to redo)' })).toBeDisabled();
  });

  it('leaves Ctrl+Z to the browser while typing in a field', async () => {
    const user = await importSample();
    await user.click(screen.getByRole('button', { name: /Apply 4 safe fixes/ }));
    await user.click(screen.getByRole('button', { name: /^Issues/ }));
    await user.selectOptions(screen.getByLabelText(/Rule/), 'email-invalid');
    await user.click(within(screen.getByRole('row', { name: /R0003/ })).getByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('New Email for R0003'), '{Control>}z{/Control}');

    expect(screen.getByRole('button', { name: /^Undo: Applied 4/ })).toBeEnabled();
  });

  it('loads the fictional demo dataset', async () => {
    const user = userEvent.setup();
    render(<App now={NOW} />);
    await user.click(screen.getByRole('button', { name: 'Load demo dataset' }));
    expect(screen.getByText('demo-admissions-inquiries.csv')).toBeInTheDocument();
    expect(Number(screen.getByRole('button', { name: /^Duplicates/ }).textContent?.replace(/\D/g, ''))).toBeGreaterThan(20);
  });

  it('starts over', async () => {
    const user = await importSample();
    await user.click(screen.getByRole('button', { name: 'Start over' }));
    expect(screen.getByRole('heading', { name: 'Import a contact or applicant export' })).toBeInTheDocument();
  });

  const issueCount = () => Number(screen.getByRole('button', { name: /^Issues/ }).textContent?.replace(/\D/g, ''));

  it('previews and applies a rule change, logs it and can undo it', async () => {
    const user = await importSample();
    const before = issueCount();
    await user.click(screen.getByRole('button', { name: 'Change rules' }));

    await user.click(screen.getByRole('checkbox', { name: 'Run rule: Email address is not valid' }));
    const previewBox = screen.getByRole('region', { name: 'Preview' });
    expect(within(previewBox).getByRole('heading', { name: '1 unsaved change' })).toBeInTheDocument();
    expect(previewBox).toHaveTextContent(`Issues: ${before} → ${before - 1}`);
    expect(issueCount()).toBe(before); // nothing changes until applied

    await user.click(screen.getByRole('button', { name: 'Apply changes' }));
    expect(issueCount()).toBe(before - 1);
    expect(screen.getByRole('heading', { name: 'No unsaved changes' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Audit log/ }));
    expect(screen.getByText('Changed rule profile "Default" (1 setting)')).toBeInTheDocument();
    expect(screen.getByText('Rule: email-invalid')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Undo: Changed rule profile/ }));
    expect(issueCount()).toBe(before);
  });

  it('blocks settings that do not make sense', async () => {
    const user = await importSample();
    await user.click(screen.getByRole('button', { name: /^Rules/ }));
    const likely = screen.getByLabelText('"Likely" at or above');
    await user.clear(likely);
    await user.type(likely, '0.6');
    expect(screen.getByRole('alert')).toHaveTextContent('"Likely" threshold cannot be lower than "possible".');
    expect(screen.getByRole('button', { name: 'Apply changes' })).toBeDisabled();
  });

  it('imports a profile file for review, and explains why a bad one is rejected', async () => {
    const user = await importSample();
    await user.click(screen.getByRole('button', { name: /^Rules/ }));
    const input = screen.getByLabelText('Import profile (JSON)');

    await user.upload(input, new File(['{"likelyThreshold":"high"}'], 'bad.json', { type: 'application/json' }));
    expect(await screen.findByText('bad.json was not loaded:')).toBeInTheDocument();
    expect(screen.getByText('"likelyThreshold" must be a number.')).toBeInTheDocument();

    const team = JSON.stringify({ version: 1, name: 'Admissions NS', requiredFields: ['firstName', 'lastName', 'email', 'phone'] });
    await user.upload(input, new File([team], 'team.json', { type: 'application/json' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Loaded "Admissions NS" from team.json');
    expect(screen.getByLabelText('Profile name')).toHaveValue('Admissions NS');
    expect(screen.getByRole('heading', { name: '2 unsaved changes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply changes' })).toBeEnabled();
  });

  const TWO_PAIRS = [
    'First Name,Last Name,Email Address,Mobile,Birthdate,Program,Last Modified',
    'Ava,MacDonald,ava.m@example.ca,(902) 555-0123,2003-05-14,Computer Science,2026-01-01T00:00:00Z',
    'Ava,MacDonald,ava.m@example.ca,(902) 555-0123,2003-05-14,Nursing,2026-11-01T00:00:00Z',
    'Liam,Okafor,liam@example.com,(506) 555-0101,2001-01-01,Business,2026-03-01T00:00:00Z',
    'Liam,Okafor,liam@example.com,(506) 555-0101,2001-01-01,Business,2026-04-01T00:00:00Z',
  ].join('\r\n');

  it('reviews and merges all likely groups as one undoable step', async () => {
    const user = userEvent.setup();
    render(<App now={NOW} />);
    await user.upload(screen.getByLabelText('Choose a CSV file'), csvFile(TWO_PAIRS));
    await user.click(await screen.findByRole('button', { name: /^Duplicates/ }));
    await user.click(screen.getByRole('button', { name: 'Merge all likely (2)…' }));

    const review = screen.getByRole('region', { name: 'Review likely merges' });
    expect(review).toHaveTextContent('2 of 2 groups selected · 1 with values to check');
    expect(within(review).getByText('Computer Science')).toBeInTheDocument(); // the program the merge would drop

    // Hold back the group whose program differs, then merge the other one.
    await user.click(within(review).getByRole('button', { name: 'Untick groups with values to check' }));
    expect(within(review).getByRole('checkbox', { name: 'Include R0001, R0002' })).not.toBeChecked();
    await user.click(within(review).getByRole('button', { name: 'Merge 1 group (2 records)' }));

    expect(screen.queryByRole('region', { name: 'Review likely merges' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Duplicates/ })).toHaveTextContent('1');

    await user.click(screen.getByRole('button', { name: /Audit log/ }));
    expect(screen.getByText('Merged 1 duplicate group (2 records → 1): R0004 into R0003')).toBeInTheDocument();
    expect(screen.getByText('Batch merge')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Undo: Merged 1 duplicate group/ }));
    expect(screen.getByRole('button', { name: /^Duplicates/ })).toHaveTextContent('2');
  });

  it('shows each group\'s confidence in the batch review and can untick the low ones', async () => {
    const user = userEvent.setup();
    render(<App now={NOW} />);
    await user.upload(screen.getByLabelText('Choose a CSV file'), csvFile(TWO_PAIRS));
    await user.click(await screen.findByRole('button', { name: /^Duplicates/ }));
    await user.click(screen.getByRole('button', { name: 'Merge all likely (2)…' }));

    const review = screen.getByRole('region', { name: 'Review likely merges' });
    expect(review).toHaveTextContent('2 of 2 groups selected · 1 with values to check · 1 low confidence');
    const ava = within(review).getByRole('checkbox', { name: 'Include R0001, R0002' }).closest('tr')!;
    const liam = within(review).getByRole('checkbox', { name: 'Include R0003, R0004' }).closest('tr')!;
    expect(ava).toHaveTextContent('low');
    expect(ava).toHaveTextContent('(R0002, newest; 1 of 2 records)');
    expect(liam).toHaveTextContent('high');

    await user.click(within(review).getByRole('button', { name: 'Untick low-confidence groups' }));
    expect(within(review).getByRole('checkbox', { name: 'Include R0001, R0002' })).not.toBeChecked();
    expect(within(review).getByRole('checkbox', { name: 'Include R0003, R0004' })).toBeChecked();
  });

  it('cancels the batch review without changing anything', async () => {
    const user = await importSample();
    await user.click(screen.getByRole('button', { name: /^Duplicates/ }));
    await user.click(screen.getByRole('button', { name: 'Merge all likely (1)…' }));
    const review = screen.getByRole('region', { name: 'Review likely merges' });
    await user.click(within(review).getByRole('button', { name: 'Select none' }));
    expect(within(review).getByRole('button', { name: /^Merge 0 groups/ })).toBeDisabled();
    await user.click(within(review).getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('region', { name: 'Merge editor' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo (nothing to undo)' })).toBeDisabled();
  });

  describe('large files (analysed in a worker)', () => {
    // Threshold 3 makes the 3-row sample count as "large"; the fake worker runs
    // the real analysis code when the test calls finish().
    const options = { threshold: 3, createWorker: () => new FakeWorker() };
    const latest = () => FakeWorker.all.at(-1)!;

    async function importLarge() {
      FakeWorker.all = [];
      const user = userEvent.setup();
      render(<App now={NOW} analysisOptions={options} />);
      await user.upload(screen.getByLabelText('Choose a CSV file'), csvFile(SAMPLE));
      await screen.findByRole('navigation', { name: 'Sections' });
      return user;
    }

    it('shows progress while the worker runs, then the results', async () => {
      await importLarge();
      expect(screen.getByRole('heading', { name: 'Analysing 3 records…' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Issues/ })).toHaveTextContent('…');
      expect(screen.queryByRole('button', { name: /Apply \d+ safe fixes/ })).not.toBeInTheDocument();

      latest().finish(2);
      expect(screen.getByLabelText('Analysis progress')).toHaveAttribute('value');
      expect(screen.getByRole('status')).toHaveTextContent(/Scoring the file as imported|Comparing records/);

      latest().finish();
      expect(screen.queryByRole('heading', { name: /Analysing/ })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Apply 4 safe fixes/ })).toBeEnabled();
    });

    it('keeps the audit log usable during a run', async () => {
      const user = await importLarge();
      await user.click(screen.getByRole('button', { name: /Audit log/ }));
      expect(screen.getByText(/Imported 3 records/)).toBeInTheDocument();
    });

    it('cancels a run when the reviewer undoes, and shows results for the undone state', async () => {
      const user = await importLarge();
      latest().finish();
      await user.click(screen.getByRole('button', { name: /Apply 4 safe fixes/ }));
      const afterFixes = latest();
      expect(screen.getByRole('heading', { name: 'Analysing 3 records…' })).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /^Undo: Applied 4/ }));
      expect(afterFixes.terminated).toBe(true);
      latest().finish();
      expect(screen.getByRole('button', { name: /Apply 4 safe fixes/ })).toBeEnabled();
    });

    it('waits for the preview before a rule change can be applied', async () => {
      const user = await importLarge();
      latest().finish();
      await user.click(screen.getByRole('button', { name: 'Change rules' }));
      await user.click(screen.getByRole('checkbox', { name: 'Run rule: Email address is not valid' }));

      const previewBox = screen.getByRole('region', { name: 'Preview' });
      expect(previewBox).toHaveTextContent('Updating the preview');
      expect(screen.getByRole('button', { name: 'Apply changes' })).toBeDisabled();

      latest().finish();
      expect(previewBox).toHaveTextContent(/Issues: \d+ → \d+/);
      expect(screen.getByRole('button', { name: 'Apply changes' })).toBeEnabled();
    });
  });

  describe('large files (read in a worker)', () => {
    // Threshold 1 byte makes every file "large"; the fake worker runs the real
    // import code when the test calls finish().
    const importOptions = { threshold: 1, createWorker: () => new FakeImportWorker() };
    const latest = () => FakeImportWorker.all.at(-1)!;

    async function startReading(file = csvFile(SAMPLE)) {
      FakeImportWorker.all = [];
      const user = userEvent.setup();
      render(<App now={NOW} importOptions={importOptions} />);
      await user.upload(screen.getByLabelText('Choose a CSV file'), file);
      return user;
    }

    it('shows progress while the file is read, then imports it', async () => {
      await startReading();
      const status = screen.getByRole('region', { name: 'Reading file' });
      expect(status).toHaveTextContent('Reading inquiries.csv…');
      expect(status).toHaveTextContent('Starting…');
      expect(screen.getByLabelText('Choose a CSV file')).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Load demo dataset' })).toBeDisabled();
      expect((latest().request!.file as File).name).toBe('inquiries.csv');

      // The whole sample fits in one piece; its last row has no line break, so it is still open.
      await latest().finish(1);
      expect(within(status).getByRole('status')).toHaveTextContent(/^0.0 of 0.0 MB · 3 rows so far · read in the background/);

      await latest().finish();
      expect(await screen.findByRole('navigation', { name: 'Sections' })).toBeInTheDocument();
      expect(screen.getByText('Ignored columns: Notes')).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Reading file' })).not.toBeInTheDocument();
      expect(latest().terminated).toBe(true);
    });

    it('cancels: stops the worker, ignores anything it sends later and lets the person choose again', async () => {
      const user = await startReading();
      const worker = latest();
      await user.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(worker.terminated).toBe(true);
      expect(screen.queryByRole('region', { name: 'Reading file' })).not.toBeInTheDocument();
      expect(screen.getByLabelText('Choose a CSV file')).toBeEnabled();

      // A result already on its way when the worker was stopped is ignored.
      worker.send({ id: worker.request!.id, type: 'result', result: { records: [], notes: ['late'] } });
      expect(screen.queryByRole('navigation', { name: 'Sections' })).not.toBeInTheDocument();
      expect(screen.queryByText('late')).not.toBeInTheDocument();
    });

    it('ignores an answer to an older request', async () => {
      await startReading();
      const worker = latest();
      worker.send({ id: worker.request!.id - 1, type: 'error', message: 'old news' });
      expect(screen.queryByText('old news')).not.toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Reading file' })).toBeInTheDocument();
    });

    it('shows the same error as on the main thread when the file cannot be used', async () => {
      await startReading(csvFile('colour,size\nred,10'));
      await latest().finish();
      expect(screen.getByRole('alert')).toHaveTextContent(/No name or email column/);
      expect(screen.queryByRole('region', { name: 'Reading file' })).not.toBeInTheDocument();
    });

    it('reads the file on the page itself if the worker fails, and says so', async () => {
      await startReading();
      latest().fail('Worker script failed to load');
      expect(await screen.findByRole('navigation', { name: 'Sections' })).toBeInTheDocument();
      expect(screen.getByText(/Background reading is not available \(Worker script failed to load\)/)).toBeInTheDocument();
      expect(screen.getByText('Ignored columns: Notes')).toBeInTheDocument();
    });

    it('reads small files without a worker', async () => {
      FakeImportWorker.all = [];
      const user = userEvent.setup();
      render(<App now={NOW} importOptions={{ ...importOptions, threshold: 1024 * 1024 }} />);
      await user.upload(screen.getByLabelText('Choose a CSV file'), csvFile(SAMPLE));
      expect(await screen.findByRole('navigation', { name: 'Sections' })).toBeInTheDocument();
      expect(FakeImportWorker.all).toHaveLength(0);
    });

    it('refuses files over 20 MB before reading them', async () => {
      const big = csvFile(SAMPLE);
      Object.defineProperty(big, 'size', { value: 21 * 1024 * 1024 });
      await startReading(big);
      expect(screen.getByRole('alert')).toHaveTextContent('The file is larger than 20 MB.');
      expect(FakeImportWorker.all).toHaveLength(0);
    });
  });
});
