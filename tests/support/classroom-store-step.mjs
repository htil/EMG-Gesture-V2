// Child-process step for restart tests: each invocation is a genuinely fresh Node process
// against a disposable data directory. Usage: node classroom-store-step.mjs <phase> <dataDir> <label> <in.json?>
import fs from 'node:fs';
import { dispatchStudyRequest } from '../../server/study-api.mjs';
import { practiceFixture, postPractice } from './classroom-backend-fixture.mjs';

const [phase, dir, label, input] = process.argv.slice(2);
process.env.EMG_ADMIN_PIN = 'classroom-test-only';
const call = (method, url, body = {}, admin = true) => {
  const u = new URL(url, 'http://local');
  return dispatchStudyRequest(dir, { method, pathname: u.pathname, searchParams: u.searchParams, headers: admin ? { 'x-admin-pin': process.env.EMG_ADMIN_PIN } : {}, body });
};
const out = value => process.stdout.write(JSON.stringify(value));

if (phase === 'create') {
  await call('PATCH', '/device', { label });
  const e = (await call('POST', '/experiments', { name: 'Restart classroom', protocolVersion: 'classroom-between-subject-v1', classroomId: 'CLASS-R', classroomSessionId: 'MEETING-R', assignedCondition: 'threshold', capturesMin: 4, capturesMax: 4, obstacleCount: 8 })).body;
  const ids = (await call('POST', '/participants/generate', { experimentId: e.id, count: 3, isTestParticipant: true })).body.participants.map(p => p.id);
  const j = (await call('POST', '/join', { id: ids[0] })).body;
  const f = practiceFixture(j);
  const rest = await postPractice((...a) => call(...a), j, f.rest);
  out({ experimentId: e.id, ids, join: j, restStatus: rest?.status ?? 200, device: (await call('GET', '/device')).body.device });
} else if (phase === 'verify') {
  const before = JSON.parse(fs.readFileSync(input, 'utf8'));
  const device = (await call('GET', '/device')).body.device;
  const exp = (await call('GET', '/experiments')).body.experiments.find(x => x.id === before.experimentId);
  const j = (await call('POST', '/join', { id: before.ids[0] })).body;
  const records = (await call('GET', `/practice/${before.ids[0]}`)).body.records;
  const zip = await call('GET', `/export/${before.experimentId}/collection`);
  fs.writeFileSync(`${dir}.zip`, zip.buffer);
  out({ device, classroom: exp.classroom, locked: exp.configurationLocked, join: { sessionId: j.sessionId, practice: j.protocolState.practice, practiceSequence: j.practiceSequence, officialSequence: j.officialSequence, classroom: j.classroom }, restKinds: records.map(r => r.kind), zipStatus: zip.status });
}
