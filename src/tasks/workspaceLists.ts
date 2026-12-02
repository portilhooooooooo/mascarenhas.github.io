// The master already receives the authorized portfolio-wide list. Do not
// request it twice. Ordinary users never request the team list without a grant.
export async function loadWorkspaceLists<T>(
  read: (path: string) => Promise<T>, isMaster: boolean, canViewOtherTasks: boolean,
): Promise<[T, T | null]> {
  if (isMaster) {
    const all = await read('/api/tasks?scope=all');
    return [all, all];
  }
  return Promise.all([
    read('/api/tasks?scope=mine'),
    canViewOtherTasks ? read('/api/tasks?scope=all') : Promise.resolve(null),
  ]);
}
