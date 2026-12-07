import { TestBed } from '@angular/core/testing';

import { DocumentReferenceResolver, ReferenceResolvingService } from './reference-resolving.service';
import { MULTI_ROOT_ECORE, SUBPACKAGES_ECORE } from './test/referencing-test-models';

describe('ReferenceResolvingService', () => {
  let service: ReferenceResolvingService;

  const resolverFor = (xml: string): DocumentReferenceResolver =>
    service.forDocument(new DOMParser().parseFromString(xml, 'application/xml'));

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ReferenceResolvingService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  describe('single root with subpackages', () => {
    let resolver: DocumentReferenceResolver;
    beforeEach(() => resolver = resolverFor(SUBPACKAGES_ECORE));

    it('resolves name paths and reports the owning package', () => {
      expect(resolver.resolve('#//Store'))
        .toMatchObject({ origin: 'local', name: 'Store', pkgUri: 'http://example.org/shop' });
      expect(resolver.resolve('#//types/OrderStatus'))
        .toMatchObject({ origin: 'local', name: 'OrderStatus', pkgUri: 'http://example.org/shop/types' });
    });

    it('reports the package path from the root package down to the direct owner', () => {
      expect(resolver.resolve('#//Store')).toMatchObject({ pkgPath: ['shop'] });
      expect(resolver.resolve('#//types/OrderStatus')).toMatchObject({ pkgPath: ['shop', 'types'] });
      expect(resolver.resolve('#//@eSubpackages.1/@eClassifiers.0/@eStructuralFeatures.2'))
        .toMatchObject({ pkgPath: ['shop', 'domain'] });
    });

    it('returns the target element for local references', () => {
      const ref = resolver.resolve('#//Store');
      expect(ref.origin === 'local' && ref.element.getAttribute('name')).toBe('Store');
    });

    it('resolves positional paths through subpackages', () => {
      expect(resolver.resolve('#//@eSubpackages.0/@eClassifiers.1').name).toBe('Money');
      expect(resolver.resolve('#//@eSubpackages.1/@eClassifiers.0/@eStructuralFeatures.2').name)
        .toBe('store');
    });

    it('marks unknown targets as unresolved and falls back to the last segment', () => {
      expect(resolver.resolve('#//Missing')).toEqual({ origin: 'unresolved', name: 'Missing' });
      expect(resolver.resolve('#//@eClassifiers.9')).toEqual({ origin: 'unresolved', name: '@eClassifiers.9' });
      expect(resolver.resolve('_unknown_id')).toEqual({ origin: 'unresolved', name: '_unknown_id' });
    });
  });

  describe('multiple roots', () => {
    let resolver: DocumentReferenceResolver;
    beforeEach(() => resolver = resolverFor(MULTI_ROOT_ECORE));

    it('resolves explicit root indices with and without #', () => {
      expect(resolver.resolve('/0/URL').name).toBe('URL');
      expect(resolver.resolve('#/0/@eClassifiers.1').name).toBe('UUID');
      expect(resolver.resolve('#/1/WebPage').name).toBe('WebPage');
    });

    it('starts the package path at the root package containing the target', () => {
      expect(resolver.resolve('/0/URL')).toMatchObject({ pkgPath: ['primitives'] });
      expect(resolver.resolve('#/1/WebPage')).toMatchObject({ pkgPath: ['content'] });
    });

    it('treats an empty root segment as root 0', () => {
      expect(resolver.resolve('#//URL').name).toBe('URL');
    });
  });

  describe('ids', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmlns:xmi="http://www.omg.org/XMI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
               xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" name="p" nsURI="urn:p">
  <eClassifiers xsi:type="ecore:EClass" xmi:id="_named" name="Named"/>
  <eClassifiers xsi:type="ecore:EClass" xmi:id="_feat_holder" name="Holder">
    <eStructuralFeatures xsi:type="ecore:EReference" xmi:id="_ref" name="ref"/>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EClass" name="NoId"/>
</ecore:EPackage>`;

    it('resolves #id and bare ids for any element, not only classifiers', () => {
      const resolver = resolverFor(xml);
      expect(resolver.resolve('#_named').name).toBe('Named');
      expect(resolver.resolve('_named').name).toBe('Named');
      expect(resolver.resolve('#_ref').name).toBe('ref');
    });

    it('resolves elements without id by path', () => {
      expect(resolverFor(xml).resolve('#//NoId').name).toBe('NoId');
    });
  });

  describe('references into other resources', () => {
    const resolver = () => resolverFor('<ecore:EPackage xmlns:ecore="x" name="p"/>');

    it('keeps the name and resource URI of a type-prefixed reference', () => {
      expect(resolver().resolve('ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//EString'))
        .toEqual({ origin: 'external', name: 'EString', resourceUri: 'http://www.eclipse.org/emf/2002/Ecore' });
      expect(resolver().resolve('other.ecore#//Base'))
        .toEqual({ origin: 'external', name: 'Base', resourceUri: 'other.ecore' });
    });

    it('distinguishes local, external and unresolved entries of a reference list', () => {
      const r = resolverFor('<ecore:EPackage xmlns:ecore="x" name="p"><eClassifiers name="A"/></ecore:EPackage>');
      const refs = r.splitReferences('#//A ecore:EClass http://www.eclipse.org/emf/2002/Ecore#//EObject #//Missing')
        .map(ref => r.resolve(ref));
      expect(refs.map(ref => [ref.origin, ref.name])).toEqual([
        ['local', 'A'],
        ['external', 'EObject'],
        ['unresolved', 'Missing'],
      ]);
    });
  });

  describe('splitReferences', () => {
    it('keeps type prefixes attached to their reference', () => {
      const resolver = resolverFor('<ecore:EPackage xmlns:ecore="x" name="p"/>');
      expect(resolver.splitReferences('#//A  ecore:EClass other.ecore#//B _id'))
        .toEqual(['#//A', 'ecore:EClass other.ecore#//B', '_id']);
    });
  });
});
