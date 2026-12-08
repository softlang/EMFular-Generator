import { Injectable } from '@angular/core';
import {EAttributeJson} from './ecore-json';
import { DocumentReferenceResolver, toTypeRef } from './reference-resolving.service';
import { primitiveTsType } from './primitive-types';

@Injectable({
  providedIn: 'root',
})
export class Attribute2JsonService {

  parseEAttribute(el: Element, resolver: DocumentReferenceResolver): EAttributeJson {
    const type = resolver.resolve(el.getAttribute('eType') ?? '');
    const typeRef = toTypeRef(type);
    const res: EAttributeJson =  {
      kind: 'EAttribute',
      name: el.getAttribute('name') ?? '',
      typeRef,
      tsType: primitiveTsType(typeRef.name) ?? (typeRef.name || 'any'),
      lowerBound: Number(el.getAttribute('lowerBound') ?? '0'),
      upperBound: Number(el.getAttribute('upperBound') ?? '1'),
    };
    if (type.origin === 'local' && typeRef.kind === 'enum') {
      res.enumDefault = this.firstLiteral(type.element);
    }
    const defaultValue = el.getAttribute('defaultValueLiteral');
    if (defaultValue !== null) {
      res.defaultValueLiteral = defaultValue;
    }
    return res;
  }

  private firstLiteral(enumEl: Element): string | undefined {
    return Array.from(enumEl.children)
      .find(c => c.tagName === 'eLiterals')
      ?.getAttribute('name') ?? undefined;
  }
}
