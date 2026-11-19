export const CLASSROOM_GAME_PROTOCOL = 'classroom-between-subject-v1';

export function stageAfterGameHandoff(protocolVersion, previousStage, completionStatus) {
  if (completionStatus !== 'incomplete') return 'results';
  return protocolVersion === CLASSROOM_GAME_PROTOCOL ? 'review' : previousStage;
}
