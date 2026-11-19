export declare const CLASSROOM_GAME_PROTOCOL: 'classroom-between-subject-v1';
export declare function stageAfterGameHandoff(
  protocolVersion: string | undefined,
  previousStage: string,
  completionStatus: 'complete' | 'incomplete' | undefined,
): string;
