export interface EPackageJson {
  name: string;
  pascalizedName: string;
  nsURI: string;
  nsPrefix: string;
  eClasses: EClassJson[];
  eEnums: EEnumJson[];
  eDataTypes: EDataTypeJson[];
  subPackages?: EPackageJson[];
}

export interface EClassifierJson {
  name: string;
}

/**
 * What a TypeRefJson points at:
 *  - class / interface / enum / dataType: classifier defined in this document
 *  - primitive: built-in Ecore data type with a TypeScript counterpart (e.g. EString)
 *  - external:  any other type from another resource, which is not followed
 *  - unknown:   anything else (unresolved or missing type)
 */
export type TypeKind = 'class' | 'interface' | 'enum' | 'dataType' | 'primitive' | 'external' | 'unknown';

/** A type used by a feature or as supertype, together with where it is defined. */
export interface TypeRefJson {
  name: string;
  kind: TypeKind;
  /**
   * Names of the packages containing the type, outermost first, e.g. ['shop', 'types'].
   * Empty if, and only if, the type is not defined in this document (e.g. EString).
   */
  pkgPath: string[];
  /**
   * nsURI of the package directly containing the type. Missing if pkgPath is empty,
   * and also if that package declares no nsURI.
   */
  pkgUri?: string;
  /** Resource a type from outside this document comes from, e.g. 'other.ecore'. Only set for those. */
  resourceUri?: string;
}

export interface EClassJson extends EClassifierJson {
  kind: "EClass";

  abstract: boolean;
  interfaceLike?: boolean;
  superTypeRefs: TypeRefJson[];  // local and external supertypes, in declared order
  attributes: EAttributeJson[];
  references: EReferenceJson[];
}

export interface EAttributeJson {
  kind: "EAttribute";
  name: string;
  typeRef: TypeRefJson;
  tsType: string;  // TypeScript type of a single value, 'any' if no type is given
  enumDefault?: string;  // first literal of the enum, only set for enum types
  lowerBound: number;
  upperBound: number;
  defaultValueLiteral?: string;
}

export interface EReferenceJson {
  kind: "EReference";

  // identity
  name: string;
  typeRef: TypeRefJson;

  // cardinality
  lowerBound: number;
  upperBound: number;

  // semantics
  containment?: boolean;
  derived?: boolean;
  transient?: boolean;
  volatile?: boolean;
  changeable?: boolean;
  resolvedOpposite?: string;
  isTreeParent?: boolean; //detects opposites of trees
}


export interface EEnumJson extends EClassifierJson {
  kind: "EEnum";

  literals: string[];
}

export interface EDataTypeJson extends EClassifierJson {
  kind: "EDataType";

  instanceTypeName: string;
}

