import { validateSpecEntity } from '@proto.ui/spec-schema';
import { describe, expect, it } from 'vitest';

const baseEntity = {
  id: 'P-VALID',
  type: 'prototype',
  title: 'Valid prototype',
  status: 'draft',
  since: '0.1.0',
};

describe('spec anatomy schema', () => {
  it('accepts a structured anatomy family with repeatable indicator roles', () => {
    const entity = validateSpecEntity({
      ...baseEntity,
      anatomy: {
        family: 'base-valid',
        roles: {
          root: {
            cardinality: {
              min: 1,
              max: 1,
            },
          },
          indicator: {
            cardinality: {
              min: 0,
              max: '*',
            },
          },
        },
        relations: [
          {
            kind: 'contains',
            parent: 'root',
            child: 'indicator',
          },
        ],
      },
    });

    expect(entity.anatomy?.roles.indicator.cardinality).toEqual({
      min: 0,
      max: '*',
    });
  });

  it('requires an anatomy family root role', () => {
    expect(() =>
      validateSpecEntity({
        ...baseEntity,
        anatomy: {
          family: 'base-invalid',
          roles: {
            indicator: {
              cardinality: {
                min: 0,
                max: '*',
              },
            },
          },
        },
      })
    ).toThrow('Anatomy family must declare a root role.');
  });

  it('validates anatomy cardinality bounds', () => {
    expect(() =>
      validateSpecEntity({
        ...baseEntity,
        anatomy: {
          family: 'base-invalid',
          roles: {
            root: {
              cardinality: {
                min: 2,
                max: 1,
              },
            },
          },
        },
      })
    ).toThrow('Anatomy cardinality max 1 must be greater than or equal to min 2.');
  });

  it('validates anatomy relation roles', () => {
    expect(() =>
      validateSpecEntity({
        ...baseEntity,
        anatomy: {
          family: 'base-invalid',
          roles: {
            root: {
              cardinality: {
                min: 1,
                max: 1,
              },
            },
          },
          relations: [
            {
              kind: 'contains',
              parent: 'root',
              child: 'missing',
            },
          ],
        },
      })
    ).toThrow('Anatomy relation child role does not exist: missing.');
  });

  it('validates partial profile cardinality overrides against base role bounds', () => {
    expect(() =>
      validateSpecEntity({
        ...baseEntity,
        anatomy: {
          family: 'base-profile-min',
          roles: {
            root: { cardinality: { min: 1, max: 1 } },
            indicator: { cardinality: { min: 0, max: 1 } },
          },
          profiles: {
            strict: {
              roles: {
                indicator: { cardinality: { min: 2 } },
              },
            },
          },
        },
      })
    ).toThrow('Anatomy cardinality max 1 must be greater than or equal to min 2.');

    expect(() =>
      validateSpecEntity({
        ...baseEntity,
        anatomy: {
          family: 'base-profile-max',
          roles: {
            root: { cardinality: { min: 1, max: 1 } },
            item: { cardinality: { min: 2, max: 4 } },
          },
          profiles: {
            compact: {
              roles: {
                item: { cardinality: { max: 1 } },
              },
            },
          },
        },
      })
    ).toThrow('Anatomy cardinality max 1 must be greater than or equal to min 2.');

    const valid = validateSpecEntity({
      ...baseEntity,
      anatomy: {
        family: 'base-profile-valid',
        roles: {
          root: { cardinality: { min: 1, max: 1 } },
          item: { cardinality: { min: 0, max: 3 } },
        },
        profiles: {
          required: {
            roles: {
              item: { cardinality: { min: 2 } },
            },
          },
        },
      },
    });
    expect(valid.anatomy?.profiles.required.roles.item.cardinality).toEqual({ min: 2 });
  });

  it('rejects profile cardinality overrides that relax family baseline min or max bounds', () => {
    expect(() =>
      validateSpecEntity({
        ...baseEntity,
        anatomy: {
          family: 'base-profile-relax-min',
          roles: {
            root: { cardinality: { min: 1, max: 1 } },
            item: { cardinality: { min: 2, max: 4 } },
          },
          profiles: {
            relaxed: {
              roles: {
                item: { cardinality: { min: 1 } },
              },
            },
          },
        },
      })
    ).toThrow('cannot relax base min 2');

    expect(() =>
      validateSpecEntity({
        ...baseEntity,
        anatomy: {
          family: 'base-profile-relax-max-finite',
          roles: {
            root: { cardinality: { min: 1, max: 1 } },
            item: { cardinality: { min: 0, max: 3 } },
          },
          profiles: {
            relaxed: {
              roles: {
                item: { cardinality: { max: 5 } },
              },
            },
          },
        },
      })
    ).toThrow('cannot relax base max 3');

    expect(() =>
      validateSpecEntity({
        ...baseEntity,
        anatomy: {
          family: 'base-profile-relax-max-unbounded',
          roles: {
            root: { cardinality: { min: 1, max: 1 } },
            item: { cardinality: { min: 0, max: 3 } },
          },
          profiles: {
            relaxed: {
              roles: {
                item: { cardinality: { max: '*' } },
              },
            },
          },
        },
      })
    ).toThrow('cannot relax base max 3');

    const tightenedFromUnbounded = validateSpecEntity({
      ...baseEntity,
      anatomy: {
        family: 'base-profile-tighten-unbounded',
        roles: {
          root: { cardinality: { min: 1, max: 1 } },
          item: { cardinality: { min: 0, max: '*' } },
        },
        profiles: {
          bounded: {
            roles: {
              item: { cardinality: { min: 1, max: 5 } },
            },
          },
        },
      },
    });
    expect(tightenedFromUnbounded.anatomy?.profiles.bounded.roles.item.cardinality).toEqual({
      min: 1,
      max: 5,
    });
  });
});
