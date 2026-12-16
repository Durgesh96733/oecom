/** TypeScript view of schemas/module.schema.json. The JSON Schema is the source of truth. */

export type AxisCondition =
  | { productTypes: string[] }
  | { businessModels: string[] }
  | { customerType: string[] }
  | { niche: string[] }
  | { region: string[] }
  | { module: string[] };

export type Condition =
  | "always"
  | AxisCondition
  | { anyOf: Condition[] }
  | { allOf: Condition[] }
  | { not: Condition };

export interface Question {
  id: string;
  prompt: string;
  type: "select" | "multiselect" | "confirm" | "text" | "integer";
  options?: { value: string; label: string; hint?: string }[];
  default: string | boolean | number | string[];
  askWhen?: Condition;
  text?: { maxLength?: number; charset?: "label" | "slug" | "email" };
  integer?: { min: number; max: number };
}

export type StepWhen =
  | "always"
  | "cart-has-physical"
  | "cart-has-digital"
  | "cart-has-service"
  | "cart-has-subscription"
  | "buyer-is-company";

export interface CheckoutStep {
  id: string;
  order: number;
  component: string;
  serverHandler?: string;
  when: StepWhen;
  terminal?: boolean;
}

export interface RouteDecl {
  path: string;
  kind: "page" | "api" | "webhook" | "server-action";
  access: "public" | "customer" | "company-member" | "company-admin" | "vendor" | "admin" | "signed-webhook";
  methods: ("GET" | "POST" | "PUT" | "PATCH" | "DELETE")[];
  rateLimit?: "none" | "standard" | "strict" | "auth";
  resource?: string;
}

export interface AbuseCase {
  id: string;
  description: string;
  stride: ("S" | "T" | "R" | "I" | "D" | "E")[];
  mitigatedBy: string[];
  test: string;
}

export interface ModuleManifest {
  schemaVersion: 1;
  id: string;
  version: string;
  kind: "core" | "capability" | "experience" | "niche-pack" | "region-pack";
  status: "stable" | "stub";
  description: string;
  activatesWhen: Condition;
  requires: string[];
  conflictsWith: { module: string; reason: string; resolution: "reject" | "prefer-self" | "prefer-other" }[];
  questions?: Question[];
  contributes: {
    features: string[];
    dataModels: { fragments: string[]; extends: { model: string; field: string; definition: string }[] };
    checkoutSteps: CheckoutStep[];
    layouts: Record<string, string>;
    routes: RouteDecl[];
    env: { name: string; required: boolean; secret: boolean; validator: string }[];
    seed: string[];
    hooks?: string;
    attributes?: { key: string; label: string; type: "text" | "enum" | "number"; unit?: string; values?: string[]; filterable: boolean }[];
  };
  security: {
    threatModel: string;
    assets: string[];
    trustBoundaries: { from: string; to: string; data: string }[];
    requiredControls: string[];
    abuseCases: AbuseCase[];
    securityTests: string[];
  };
}
