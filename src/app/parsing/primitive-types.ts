/** TypeScript counterparts of the built-in Ecore data types. */
const PRIMITIVE_TYPES: ReadonlyMap<string, string> = new Map([
  ['EString', 'string'],
  ['EBoolean', 'boolean'],
  ['EBooleanObject', 'boolean'],
  ['EInt', 'number'],
  ['EIntegerObject', 'number'],
  ['ELong', 'number'],
  ['ELongObject', 'number'],
  ['EShort', 'number'],
  ['EShortObject', 'number'],
  ['EFloat', 'number'],
  ['EFloatObject', 'number'],
  ['EDouble', 'number'],
  ['EDoubleObject', 'number'],
  ['EDate', 'Date'],
  ['EByteArray', 'Uint8Array'],
]);

/** The TypeScript type for a built-in Ecore data type, undefined for any other name. */
export function primitiveTsType(ecoreName: string): string | undefined {
  return PRIMITIVE_TYPES.get(ecoreName);
}
