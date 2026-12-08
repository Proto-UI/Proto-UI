import { DisposedInstanceError } from './actions.ts';
import { PartDomain, PartParticipant as BasePartParticipant } from '@proto.ui/module-anatomy/web';
export { PartDomain };

export class PartParticipant<Roles, K extends keyof Roles> extends BasePartParticipant<Roles, K> {
  constructor(role: K, root: boolean) {
    super(role, root, () => new DisposedInstanceError());
  }
}
