import { Injectable } from '@angular/core';
import { TypeKind, TypeRefJson } from './ecore-json';
import { primitiveTsType } from './primitive-types';

/**
 * Outcome of resolving one reference. `name` is always set, so callers that
 * only need a type name can use it directly; `origin` tells them how much to
 * trust it.
 *  - local:      target found in this document (`name` is its name attribute,
 *                `pkgPath` the names of its enclosing packages, outermost first)
 *  - external:   target lives in another resource and is not followed
 *                (`name` is the last segment of the fragment)
 *  - unresolved: no target found (`name` is the last segment of the raw string)
 */
export type ResolvedRef =
  | { origin: 'local'; name: string; element: Element; pkgPath: string[]; pkgUri?: string }
  | { origin: 'external'; name: string; resourceUri: string }
  | { origin: 'unresolved'; name: string };

/** Reduces a resolved reference to what the JSON model exposes to the generator. */
export function toTypeRef(ref: ResolvedRef): TypeRefJson {
  const kind = typeKind(ref);
  switch (ref.origin) {
    case 'local':
      return { name: ref.name, kind, pkgPath: ref.pkgPath, pkgUri: ref.pkgUri };
    case 'external':
      return { name: ref.name, kind, pkgPath: [], resourceUri: ref.resourceUri };
    case 'unresolved':
      return { name: ref.name, kind, pkgPath: [] };
  }
}

function typeKind(ref: ResolvedRef): TypeKind {
  // by name only: models that redefine e.g. EString locally still get the primitive
  if (primitiveTsType(ref.name)) {
    return 'primitive';
  }
  if (ref.origin !== 'local') {
    return ref.origin === 'external' ? 'external' : 'unknown';
  }
  switch (ref.element.getAttribute('xsi:type')) {
    case 'ecore:EClass':
      return ref.element.getAttribute('interface') === 'true' ? 'interface' : 'class';
    case 'ecore:EEnum':
      return 'enum';
    case 'ecore:EDataType':
      return 'dataType';
    default:
      return 'unknown';
  }
}

@Injectable({
  providedIn: 'root',
})
export class ReferenceResolvingService {

  /** Creates a resolver that is scoped to a single parsed .ecore document. */
  forDocument(doc: Document): DocumentReferenceResolver {
    return new DocumentReferenceResolver(doc);
  }
}

/**
 * Resolves EMF references (eType, eSuperTypes, eOpposite, ...) within one
 * document to the element they point at. Supported forms:
 *
 *  - xmi:id                  `#_cls_edge`, `_cls_edge`
 *  - name path               `#//Book`, `#//types/OrderStatus`, `#//Book/library`
 *  - positional path         `#//@eClassifiers.2/@eStructuralFeatures.0`
 *  - explicit root index     `#/1/Foo`, `/0/@eClassifiers.1`
 *  - other resources         `ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//EString`
 *    (not followed, only the name and the resource URI are reported)
 */
export class DocumentReferenceResolver {

  /** The resource's root objects: children of <xmi:XMI>, otherwise the document element. */
  private readonly roots: Element[];
  private readonly idIndex = new Map<string, Element>();

  constructor(doc: Document) {
    const docElem = doc.documentElement;
    this.roots = docElem.tagName === 'xmi:XMI' ? Array.from(docElem.children) : [docElem];

    for (const el of Array.from(doc.getElementsByTagName('*'))) {
      const id = el.getAttribute('xmi:id');
      if (id) {
        this.idIndex.set(id, el);
      }
    }
  }

  /** Resolves a single reference. Never fails; check `origin` instead. */
  resolve(raw: string): ResolvedRef {
    const { uri, fragment } = this.split(raw);
    if (uri) {
      return { origin: 'external', name: this.lastSegment(fragment), resourceUri: uri };
    }
    const element = this.findElement(fragment);
    if (!element) {
      return { origin: 'unresolved', name: this.lastSegment(raw) };
    }
    const packages = this.enclosingPackages(element);
    return {
      origin: 'local',
      name: element.getAttribute('name') ?? '',
      element,
      pkgPath: packages.map(p => p.getAttribute('name') ?? ''),
      pkgUri: packages.at(-1)?.getAttribute('nsURI') ?? undefined,
    };
  }

  /**
   * Splits a multi-valued attribute into single references. A type prefix
   * like `ecore:EClass` belongs to the reference that follows it.
   */
  splitReferences(raw: string): string[] {
    const tokens = raw.split(/\s+/).filter(Boolean);
    const refs: string[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const next = tokens[i + 1];
      if (this.isTypePrefix(tokens[i]) && next?.includes('#')) {
        refs.push(`${tokens[i]} ${next}`);
        i++;
      } else {
        refs.push(tokens[i]);
      }
    }
    return refs;
  }

  private isTypePrefix(token: string): boolean {
    return /^[\w.-]+:[\w.-]+$/.test(token);
  }

  /** Separates `[typePrefix ]uri#fragment` into resource URI and fragment. */
  private split(raw: string): { uri: string; fragment: string } {
    const parts = raw.trim().split(/\s+/);
    const ref = parts[parts.length - 1];
    const hash = ref.indexOf('#');
    return hash >= 0
      ? { uri: ref.substring(0, hash), fragment: ref.substring(hash + 1) }
      : { uri: '', fragment: ref };
  }

  private findElement(fragment: string): Element | undefined {
    if (!fragment) {
      return undefined;
    }
    if (!fragment.startsWith('/')) {
      return this.idIndex.get(fragment);
    }
    const [rootSegment, ...segments] = fragment.substring(1).split('/');
    let current: Element | undefined = this.roots[rootSegment === '' ? 0 : Number(rootSegment)];
    for (const segment of segments) {
      if (!current) {
        return undefined;
      }
      current = this.child(current, decodeURIComponent(segment));
    }
    return current;
  }

  /** Follows one path segment: `@feature.index` (positional) or a name. */
  private child(parent: Element, segment: string): Element | undefined {
    const children = Array.from(parent.children);
    if (segment.startsWith('@')) {
      const dot = segment.lastIndexOf('.');
      const feature = dot > 0 ? segment.substring(1, dot) : segment.substring(1);
      const index = dot > 0 ? Number(segment.substring(dot + 1)) : 0;
      return children.filter(c => c.tagName === feature)[index];
    }
    return children.find(c => c.getAttribute('name') === segment);
  }

  /** All packages containing `el`, from the root package down to the direct owner. */
  private enclosingPackages(el: Element): Element[] {
    const packages: Element[] = [];
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (p.tagName.endsWith('EPackage') || p.tagName === 'eSubpackages') {
        packages.unshift(p);
      }
    }
    return packages;
  }

  private lastSegment(raw: string): string {
    return raw.split(/[/#]/).pop() ?? raw;
  }
}
