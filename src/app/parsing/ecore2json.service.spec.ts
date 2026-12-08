import { TestBed } from '@angular/core/testing';
import { Ecore2JsonService } from './ecore2json.service';
import {
  POSITIONAL_ECORE,
  SUBPACKAGES_ECORE,
  MULTI_ROOT_ECORE,
  ID_REFERENCES_ECORE,
  MIXED_REFERENCES_ECORE,
  SUPERTYPES_ECORE,
} from './test/referencing-test-models';

describe('Ecore2JsonService - Reference Resolution Suite', () => {
  let service: Ecore2JsonService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(Ecore2JsonService);
  });

  // =========================================================================
  // 0. PACKAGE DISCOVERY (order, subpackages, root detection)
  // =========================================================================
  describe('Package discovery', () => {
    it('should return top-level packages in document order', () => {
      const packages = service.parse(MULTI_ROOT_ECORE);
      expect(packages.map((p) => p.name)).toEqual(['primitives', 'content']);
    });

    it('should attach subpackages to their parent in document order', () => {
      const packages = service.parse(SUBPACKAGES_ECORE);
      expect(packages.map((p) => p.name)).toEqual(['shop']);

      const shop = packages[0];
      expect(shop.subPackages?.map((p) => p.name)).toEqual(['types', 'domain']);
      expect(shop.eClasses.map((c) => c.name)).toEqual(['Store']);

      const [types, domain] = shop.subPackages!;
      expect(types.nsURI).toBe('http://example.org/shop/types');
      expect(types.eEnums.map((e) => e.name)).toEqual(['OrderStatus']);
      expect(types.eDataTypes.map((d) => d.name)).toEqual(['Money']);
      expect(domain.eClasses.map((c) => c.name)).toEqual(['Order']);
    });

    it('should parse nested subpackages recursively', () => {
      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
               xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" name="a">
  <eSubpackages name="b">
    <eSubpackages name="c1"/>
    <eSubpackages name="c2">
      <eClassifiers xsi:type="ecore:EClass" name="Leaf"/>
    </eSubpackages>
  </eSubpackages>
</ecore:EPackage>`;
      const [a] = service.parse(xml);
      const b = a.subPackages![0];
      expect(b.name).toBe('b');
      expect(b.subPackages?.map((p) => p.name)).toEqual(['c1', 'c2']);
      expect(b.subPackages![1].eClasses.map((c) => c.name)).toEqual(['Leaf']);
    });

    it('should only recognise packages by tag name, not by xmi:type', () => {
      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<xmi:XMI xmlns:xmi="http://www.omg.org/XMI" xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore">
  <contents xmi:type="ecore:EPackage" name="ignored"/>
  <ecore:EPackage name="kept"/>
</xmi:XMI>`;
      expect(service.parse(xml).map((p) => p.name)).toEqual(['kept']);
    });
  });

  // =========================================================================
  // 1. POSITIONAL REFERENCES TEST
  // =========================================================================
  describe('Positional XPath References (#//@eClassifiers.N)', () => {
    it('should resolve positional superTypes, eType, and eOpposite', () => {
      const packages = service.parse(POSITIONAL_ECORE);
      expect(packages.length).toBe(1);

      const pkg = packages[0];
      const employee = pkg.eClasses.find((c) => c.name === 'Employee');
      const department = pkg.eClasses.find((c) => c.name === 'Department');

      expect(employee).toBeDefined();
      expect(department).toBeDefined();

      // 1. Positional eSuperTypes resolution (#//@eClassifiers.0 -> NamedElement)
      expect(employee?.superTypeRefs.map((r) => r.name)).toContain('NamedElement');
      expect(department?.superTypeRefs.map((r) => r.name)).toContain('NamedElement');

      // 2. Positional eType on EReference (#//@eClassifiers.2 -> Department)
      const deptRef = employee?.references.find((r) => r.name === 'department');
      expect(deptRef?.typeRef.name).toBe('Department');

      // 3. Positional eOpposite resolution (#//@eClassifiers.2/@eStructuralFeatures.0 -> employees)
      expect(deptRef?.resolvedOpposite).toBe('employees');

      // 4. Positional eType & eOpposite on Department.employees
      const empRef = department?.references.find((r) => r.name === 'employees');
      expect(empRef?.typeRef.name).toBe('Employee');
      expect(empRef?.resolvedOpposite).toBe('department');

      // 5. Tree Parent inference via containment + opposite
      expect(deptRef?.isTreeParent).toBeTruthy();
    });
  });

  // =========================================================================
  // 2. SUBPACKAGES & CROSS-PACKAGE REFERENCES TEST
  // =========================================================================
  describe('Subpackages and Sibling Package References', () => {
    it('should resolve cross-subpackage attributes and references', () => {
      const packages = service.parse(SUBPACKAGES_ECORE);

      // Locate domain subpackage of the root package
      const domainPkg = packages[0].subPackages?.find((p) => p.name === 'domain');
      const orderClass = domainPkg?.eClasses.find((c) => c.name === 'Order');
      expect(orderClass).toBeDefined();

      // 1. Attribute referencing an EEnum in sibling subpackage (#//types/OrderStatus)
      const statusAttr = orderClass?.attributes.find((a) => a.name === 'status');
      expect(statusAttr?.typeRef.name).toBe('OrderStatus');

      // 2. Attribute referencing an EDataType via positional path (#//@eSubpackages.0/@eClassifiers.1 -> Money)
      const totalAmountAttr = orderClass?.attributes.find((a) => a.name === 'totalAmount');
      expect(totalAmountAttr?.typeRef.name).toBe('Money');

      // 3. Reference pointing up to root package (#//Store)
      const storeRef = orderClass?.references.find((r) => r.name === 'store');
      expect(storeRef?.typeRef.name).toBe('Store');
    });
  });

  // =========================================================================
  // 3. MULTI-ROOT PACKAGES IN XMI (<xmi:XMI>) TEST
  // =========================================================================
  describe('Multi-Root Packages & Root Index Notation (/0/, /1/)', () => {
    it('should resolve references across peer root packages in XMI', () => {
      const packages = service.parse(MULTI_ROOT_ECORE);
      expect(packages.length).toBe(2);

      const contentPkg = packages.find((p) => p.name === 'content');
      const webPageClass = contentPkg?.eClasses.find((c) => c.name === 'WebPage');
      expect(webPageClass).toBeDefined();

      // 1. Root index notation (/0/URL)
      const linkAttr = webPageClass?.attributes.find((a) => a.name === 'link');
      expect(linkAttr?.typeRef.name).toBe('URL');

      // 2. Positional root index notation (#/0/@eClassifiers.1 -> UUID)
      const pageIdAttr = webPageClass?.attributes.find((a) => a.name === 'pageId');
      expect(pageIdAttr?.typeRef.name).toBe('UUID');
    });
  });

  // =========================================================================
  // 4. XMI ID REFERENCES TEST (xmi:id)
  // =========================================================================
  describe('XMI ID References (#_id and bare _id)', () => {
    it('should resolve references using document-wide xmi:id', () => {
      const packages = service.parse(ID_REFERENCES_ECORE);
      const pkg = packages[0];

      const nodeClass = pkg.eClasses.find((c) => c.name === 'Node');
      const edgeClass = pkg.eClasses.find((c) => c.name === 'Edge');

      expect(nodeClass).toBeDefined();
      expect(edgeClass).toBeDefined();

      // 1. #_id reference (Node.outgoing -> #_cls_edge)
      const outgoingRef = nodeClass?.references.find((r) => r.name === 'outgoing');
      expect(outgoingRef?.typeRef.name).toBe('Edge');

      // 2. Bare _id reference (Edge.target -> _cls_node)
      const targetRef = edgeClass?.references.find((r) => r.name === 'target');
      expect(targetRef?.typeRef.name).toBe('Node');
    });
  });

  // =========================================================================
  // 5. MIXED / REAL-WORLD REFERENCES TEST
  // =========================================================================
  describe('Standard Mixed References (Ecore primitives, name paths, opposites)', () => {
    it('should resolve standard Ecore types and opposite pairs', () => {
      const packages = service.parse(MIXED_REFERENCES_ECORE);
      const pkg = packages[0];

      const library = pkg.eClasses.find((c) => c.name === 'Library');
      const book = pkg.eClasses.find((c) => c.name === 'Book');

      // 1. Built-in Ecore datatypes
      const libNameAttr = library?.attributes.find((a) => a.name === 'name');
      expect(libNameAttr?.typeRef.name).toBe('EString');

      const bookPagesAttr = book?.attributes.find((a) => a.name === 'pages');
      expect(bookPagesAttr?.typeRef.name).toBe('EInt');

      // 2. Name-based opposite resolution
      const booksRef = library?.references.find((r) => r.name === 'books');
      const libRef = book?.references.find((r) => r.name === 'library');

      expect(booksRef?.typeRef.name).toBe('Book');
      expect(booksRef?.resolvedOpposite).toBe('library');

      expect(libRef?.typeRef.name).toBe('Library');
      expect(libRef?.resolvedOpposite).toBe('books');

      // 3. Tree Parent inference (Library contains books -> Library is tree parent of Book)
      expect(libRef?.isTreeParent).toBeTruthy();
      expect(booksRef?.isTreeParent).toBeFalsy();
    });
  });

  describe('Packages of used types', () => {
    it('should expose the package path and URI of attribute and reference types', () => {
      const domain = service.parse(SUBPACKAGES_ECORE)[0].subPackages?.find((p) => p.name === 'domain');
      const order = domain?.eClasses.find((c) => c.name === 'Order');
      expect(order?.attributes.map((a) => a.typeRef)).toEqual([
        { name: 'OrderStatus', kind: 'enum', pkgPath: ['shop', 'types'], pkgUri: 'http://example.org/shop/types' },
        { name: 'Money', kind: 'dataType', pkgPath: ['shop', 'types'], pkgUri: 'http://example.org/shop/types' },
      ]);
      expect(order?.references[0].typeRef)
        .toEqual({ name: 'Store', kind: 'class', pkgPath: ['shop'], pkgUri: 'http://example.org/shop' });
    });

    it('should distinguish supertypes with the same name by package path', () => {
      const billing = service.parse(SUPERTYPES_ECORE)[0].subPackages?.find((p) => p.name === 'billing');
      const superTypeRefs = (name: string) => billing?.eClasses.find((c) => c.name === name)?.superTypeRefs;
      expect(superTypeRefs('PremiumAccount'))
        .toEqual([{ name: 'Account', kind: 'class', pkgPath: ['inherit', 'auth'], pkgUri: 'http://example.org/inherit/auth' }]);
      expect(superTypeRefs('AuditedAccount'))
        .toEqual([{ name: 'Account', kind: 'class', pkgPath: ['inherit', 'billing'], pkgUri: 'http://example.org/inherit/billing' },
          { name: 'EObject', kind: 'external', pkgPath: [], resourceUri: 'http://www.eclipse.org/emf/2002/Ecore' }]);
    });

    it('should give external types an empty package path', () => {
      const library = service.parse(MIXED_REFERENCES_ECORE)[0].eClasses.find((c) => c.name === 'Library');
      const nameAttr = library?.attributes.find((a) => a.name === 'name');
      expect(nameAttr?.typeRef).toEqual({ name: 'EString', kind: 'primitive', pkgPath: [], resourceUri: 'http://www.eclipse.org/emf/2002/Ecore' });
    });
  });

  describe('Type kinds and TypeScript types', () => {
    const pkg = () => service.parse(`<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmlns:xmi="http://www.omg.org/XMI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
               xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" name="p" nsURI="urn:p">
  <eClassifiers xsi:type="ecore:EEnum" name="Color"><eLiterals name="RED"/><eLiterals name="BLUE"/></eClassifiers>
  <eClassifiers xsi:type="ecore:EDataType" name="Money"/>
  <eClassifiers xsi:type="ecore:EClass" name="Named" abstract="true" interface="true"/>
  <eClassifiers xsi:type="ecore:EClass" name="Base"/>
  <eClassifiers xsi:type="ecore:EClass" name="C" eSuperTypes="#//Named #//Base">
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="count" eType="ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//ELongObject"/>
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="color" eType="#//Color"/>
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="price" eType="#//Money"/>
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="other" eType="ecore:EDataType other.ecore#//Custom"/>
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="untyped"/>
  </eClassifiers>
</ecore:EPackage>`)[0];

    it('should resolve kind, TypeScript type and enum default of attributes', () => {
      const c = pkg().eClasses.find((cls) => cls.name === 'C');
      expect(c?.attributes.map((a) => [a.name, a.typeRef.kind, a.tsType, a.enumDefault])).toEqual([
        ['count', 'primitive', 'number', undefined],
        ['color', 'enum', 'Color', 'RED'],
        ['price', 'dataType', 'Money', undefined],
        ['other', 'external', 'Custom', undefined],
        ['untyped', 'unknown', 'any', undefined],
      ]);
    });

    it('should distinguish interfaces from classes in supertypes', () => {
      const c = pkg().eClasses.find((cls) => cls.name === 'C');
      expect(c?.superTypeRefs.map((s) => [s.name, s.kind])).toEqual([['Named', 'interface'], ['Base', 'class']]);
    });
  });

  describe('Supertypes', () => {
    it('should keep local and external supertypes and drop unresolvable ones', () => {
      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmlns:xmi="http://www.omg.org/XMI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
               xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" name="p" nsURI="urn:p">
  <eClassifiers xsi:type="ecore:EClass" name="A"/>
  <eClassifiers xsi:type="ecore:EClass" name="B"
                eSuperTypes="#//A ecore:EClass http://www.eclipse.org/emf/2002/Ecore#//EObject #//Missing"/>
</ecore:EPackage>`;
      const b = service.parse(xml)[0].eClasses.find((c) => c.name === 'B');
      expect(b?.superTypeRefs.map((r) => r.name)).toEqual(['A', 'EObject']);
      expect(b?.superTypeRefs[1])
        .toEqual({ name: 'EObject', kind: 'external', pkgPath: [], resourceUri: 'http://www.eclipse.org/emf/2002/Ecore' });
    });
  });
});
