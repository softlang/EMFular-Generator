import { Injectable } from '@angular/core';
import {
  EAttributeJson,
  EClassJson,
  EPackageJson,
  EReferenceJson
} from '../../parsing/ecore-json';
import { localSuperTypes } from './local-super-types';
import { TemplateLoadService } from '../../utils/template-load.service';
import { PlaceholderReplacerService } from '../../utils/place-holder-replacer.service';
import { ZipService } from '../../utils/zip.service';

@Injectable({
  providedIn: 'root',
})
export class ClassGenerationService {

  private srcFolder = 'assets/templates/model/v10/core/';

  constructor(
    private loader: TemplateLoadService,
    private replacer: PlaceholderReplacerService,
    private zip: ZipService
  ) {}

  async generateClasses(model: EPackageJson) {
    const classTemplate = await this.loader.loadTemplate(
      this.srcFolder + 'class.ts.template.ts'
    );
    const targetFolder = `src/app/${model.name}/core/`

    for (const cls of model.eClasses) {
      if (cls.interfaceLike) continue; // interfaces handled on interface service

      const fileContent = this.buildClassFile(cls, model, classTemplate);
      this.zip.addFile(`${targetFolder}/${cls.name}.ts`, fileContent);
    }
  }

  private buildClassFile(
    cls: EClassJson,
    model: EPackageJson,
    template: string
  ): string {

    const ATTRIBUTES = this.buildAttributes(cls);
    const REFERENCES = this.buildReferences(cls);

    // enums and data types both live in _meta_
    const usedMetaTypes = new Set(
      cls.attributes
        .map(a => a.typeRef)
        .filter(t => t.kind === 'enum' || t.kind === 'dataType')
        .map(t => t.name)
    );

    //distinguish interfaces and real classes on super:
    const superTypes = localSuperTypes(cls);
    const interfaces = superTypes.filter(s => s.kind === 'interface').map(s => s.name);
    const realClasses = superTypes.filter(s => s.kind !== 'interface').map(s => s.name);

    // implements:
    const IMPLEMENTS = interfaces.length > 0
      ? `implements ${interfaces.join(', ')}`
      : '';

    // real parent (extends)
    const realParent = realClasses[0] ?? null;
    const EXTENDS = realParent ?? 'Referencable<any>';

    const IMPORTS = this.buildImports(cls, interfaces, realParent, usedMetaTypes, model);


    return this.replacer.applyPlaceholders(template, {
      IMPORTS,
      modelMeta: `${model.name}Meta`,
      className: cls.name,
      abstract: this.asAbstract(cls),
      EXTENDS,
      IMPLEMENTS,
      ATTRIBUTES,
      REFERENCES,
    });
  }

  private buildImports(
    cls: EClassJson,
    interfaces: string[],
    realParent: string|null,
    usedMetaTypes: Set<string>,
    model: EPackageJson): string {
    const imports = new Set<string>();
    //basic import: eClass and attribuets and reference decorators if needed from emfular:
    imports.add(`import { eClass${cls.references.length>0? ', reference': ''}${cls.attributes.length>0? ', attribute': ''} } from 'emfular-core'`)

    // interface supertypes (type-only)
    interfaces.forEach(i =>
      imports.add(`import type { ${i} } from './${i}';`)
    );
    // referenced types (type-only), but skip real parent and self
    cls.references.forEach(ref => {
      if (ref.typeRef.name === realParent) return;
      if (ref.typeRef.name === cls.name) return;
      imports.add(`import type { ${ref.typeRef.name} } from './${ref.typeRef.name}';`);
    });
    //modelList if needed (type-only)
    if (cls.references.some(r => r.upperBound !== 1)) {
      imports.add(`import type { ModelList } from 'emfular-core';`);
    }
    // meta:
    imports.add(`import { ${model.name}Meta${cls.references.length> 0?`, ${cls.name}Refs`:'' }${usedMetaTypes.size>0?", "+Array.from(usedMetaTypes).join(", "):''} } from './_meta_';`)

    if (realParent) {
      imports.add(`import { ${realParent} } from './${realParent}';`);
    } else {
      imports.add(`import { Referencable } from 'emfular-core';`);
    }

    return Array.from(imports).join('\n');
  }

  private buildReferences(cls: EClassJson): string {
    return cls.references
      .map(ref => {
        if(ref.derived)
          return this.buildDerivedRef(ref, cls.name)
        else
          return this.buildNormalRef(ref, cls.name)
      }).join('\n\n');
  }

  private buildNormalRef(ref: EReferenceJson, className: string) {
    const type = ref.upperBound === 1
      ? ref.typeRef.name
      : `ModelList<${ref.typeRef.name}>`;
    return `  @reference(${className}Refs.${ref.name})\n  declare ${ref.name}: ${type};`;
  }

  private buildDerivedRef(ref: EReferenceJson, className: string) {
    //right now just create a getter with right type:
    const type = ref.upperBound === 1
      ? ref.typeRef.name+(ref.lowerBound!==1?"|undefined":"")
      : ref.typeRef.name+"[]"
    const notImplemented = "throw new Error('Method not implemented.'); //TODO"
    return `  get ${ref.name}(): ${type} {\n\t\t${notImplemented}\n  }\n`;
  }

  private buildAttributes(cls: EClassJson): string {
    return cls.attributes
      .map(a => this.buildAttribute(a))
      .join('\n\n');
  }

  private buildAttribute(attr: EAttributeJson): string {
      const optional = attr.lowerBound === 0 ? "?" : "";
      const isList =  attr.upperBound === -1 || attr.upperBound > 1
      const initializer = attr.typeRef.kind === 'enum'
      ? this.buildEnumInitializer(attr, isList)
      : this.buildPrimitiveInitializer(attr, isList);

      return `  @attribute()\n  ${attr.name}${optional}: ${attr.tsType}${initializer};`;
  }

  private parseMultiDefault(multiDefault: string): string[] {
    return multiDefault
      .split(",")
      .map(s => s.trim())  // remove whitespace
      .filter(s => s.length > 0);
  }

  // --- primitive types ----

  private buildPrimitiveInitializer(attr: EAttributeJson, isList: boolean): string {
    if (attr.defaultValueLiteral !== undefined) {
      return " = " + this.formatPrimitiveDefault(attr.defaultValueLiteral, attr.tsType, isList);
    }
    if (attr.lowerBound === 1) {
      return " = " + this.emfPrimitiveDefault(attr.tsType, isList);
    }
    return "";
  }

  private formatPrimitiveDefault(defaultAttr: string, tsType: string, isList: boolean): string {
    if (tsType === "string") {
      if(isList) {
        this.parseMultiDefault(defaultAttr)
      } else
        return JSON.stringify(defaultAttr);
    }
    return defaultAttr;
  }

  private emfPrimitiveDefault(tsType: string, isList: boolean): string {
    if(isList) {
      return "[]"
    }
    switch (tsType) {
      case "string": return '""';
      case "number": return "0";
      case "boolean": return "false";
      case "Date": return "null";
      case "Uint8Array": return "new Uint8Array()";
      default: return "undefined";
    }
  }

  //---- Enum handling -----
  private buildEnumInitializer(attr: EAttributeJson, isList: boolean): string {
    if(isList) {
      return this.buildEnumListInitializer(attr)
    } else {
      return this.buildEnumSingleInitializer(attr)
    }
  }

  private buildEnumListInitializer(attr: EAttributeJson): string {
    if (attr.defaultValueLiteral !== undefined) {
      const valuesStr = this.parseMultiDefault(attr.defaultValueLiteral)
        .map(v => this.getEnumValue(v, attr))
        .join(", ")
      return ` = [${valuesStr}]`;
    }
    if (attr.lowerBound === 1) {
      return ` = []`;
    }
    return "";
  }

  private buildEnumSingleInitializer(attr: EAttributeJson): string {
    if (attr.defaultValueLiteral !== undefined) {
      return ` = ${this.getEnumValue(attr.defaultValueLiteral, attr)}`;
    }
    if (attr.lowerBound === 1) {
      return ` = ${this.getEnumDefault(attr)}`;
    }
    return "";
  }

  getEnumDefault(attr: EAttributeJson): string {
    return `${attr.typeRef.name}.${attr.enumDefault}`;
  }

  getEnumValue(value: string, attr: EAttributeJson): string {
    return ` = ${attr.typeRef.name}.${value}`; //todo could sanitize/check
  }

  asAbstract(meta:EClassJson): string {
    return meta.abstract?" abstract ": " "
  }
}
