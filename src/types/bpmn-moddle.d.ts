declare module "bpmn-moddle" {
  export type ParseContext = { addWarning: (warning: { message: string; error?: Error }) => void };
  export class BpmnModdle {
    constructor(packages?: Record<string, unknown>, options?: Record<string, unknown>);
    fromXML(
      xml: string,
      typeName?: string,
      readerOptions?: { handler?: (this: object, typeName: string) => object },
    ): Promise<{ rootElement: unknown; warnings: unknown[] }>;
    toXML(element: unknown, options?: Record<string, unknown>): Promise<{ xml: string }>;
    create(type: string, attrs?: Record<string, unknown>): unknown;
  }
}
