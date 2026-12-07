import { EClassJson, TypeRefJson } from '../../parsing/ecore-json';

/**
 * The supertypes code is generated for. External ones are skipped for now.
 * todo generate an artificial file for external supertypes and reference it instead
 */
export function localSuperTypes(cls: EClassJson): TypeRefJson[] {
  return cls.superTypeRefs.filter(ref => ref.resourceUri === undefined);
}
