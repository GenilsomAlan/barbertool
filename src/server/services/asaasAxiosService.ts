import axios, { AxiosInstance, AxiosRequestConfig } from "axios";

/**
 * Interface para os dados de criação de cliente no Asaas
 */
export interface CreateCustomerInput {
  name: string;
  cpfCnpj: string;
  email: string;
  phone?: string;
  mobilePhone?: string;
  address?: string;
  addressNumber?: string;
  complement?: string;
  province?: string;
  postalCode?: string;
  externalReference?: string;
  notificationDisabled?: boolean;
  additionalEmails?: string;
  [key: string]: any;
}

/**
 * Interface para os dados de criação de assinatura recorrente no Asaas
 */
export interface CreateSubscriptionInput {
  customer: string;
  value: number;
  billingType: "CREDIT_CARD" | "PIX" | "BOLETO" | "UNDEFINED" | string;
  nextDueDate?: string;
  description?: string;
  creditCard?: {
    holderName: string;
    number: string;
    expiryMonth: string;
    expiryYear: string;
    ccv: string;
  };
  creditCardHolderInfo?: {
    name: string;
    email: string;
    cpfCnpj: string;
    postalCode: string;
    addressNumber: string;
    addressComplement?: string;
    phone: string;
    mobilePhone?: string;
  };
  creditCardToken?: string;
  remoteIp?: string;
  [key: string]: any;
}

/**
 * Configuração da URL base da API Sandbox do Asaas v3
 */
const DEFAULT_ASAAS_BASE_URL = "https://api-sandbox.asaas.com/v3";

/**
 * Instância Axios configurada para a API v3 do Asaas.
 * - baseURL: https://api-sandbox.asaas.com/v3
 * - Header access_token: lido dinamicamente de process.env.ASAAS_API_KEY
 */
export const asaasClient: AxiosInstance = axios.create({
  baseURL: DEFAULT_ASAAS_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 30000,
});

// Interceptor de requisição: injeta o header access_token e normaliza rotas /v3/
asaasClient.interceptors.request.use((config) => {
  const apiKey = process.env.ASAAS_API_KEY;
  if (apiKey) {
    config.headers.set("access_token", apiKey);
  }

  // Se a rota passada começar com /v3/ e a baseURL já terminar com /v3,
  // removemos o prefixo para evitar duplicar a rota para /v3/v3/...
  if (config.url && config.url.startsWith("/v3/")) {
    config.url = config.url.replace(/^\/v3/, "");
  }

  return config;
});

// Interceptor de resposta: extrai erros amigáveis da API Asaas sem expor segredos
asaasClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response) {
      const { status, data } = error.response;
      let message = `Erro Asaas (HTTP ${status})`;

      if (data?.errors && Array.isArray(data.errors) && data.errors.length > 0) {
        const descriptions = data.errors
          .map((e: any) => e.description || e.code)
          .join(" | ");
        message = `Erro Asaas: ${descriptions}`;
      } else if (data?.message) {
        message = `Erro Asaas: ${data.message}`;
      }

      const enhancedError: any = new Error(message);
      enhancedError.status = status;
      enhancedError.asaasErrors = data?.errors || [];
      enhancedError.responseData = data;
      return Promise.reject(enhancedError);
    }
    return Promise.reject(error);
  }
);

/**
 * 1) createCustomer:
 * Envia nome, CPF/CNPJ e e-mail para POST /v3/customers e retorna o ID do cliente.
 * 
 * Suporta assinatura por objeto ou parâmetros posicionais:
 * - createCustomer({ name, cpfCnpj, email })
 * - createCustomer(name, cpfCnpj, email)
 * 
 * @param customerOrName Objeto com dados do cliente OU string com o nome
 * @param cpfCnpj CPF ou CNPJ do cliente (quando usado de forma posicional)
 * @param email E-mail do cliente (quando usado de forma posicional)
 * @returns ID do cliente criado no Asaas (ex: "cus_000005934528")
 */
export async function createCustomer(
  customerOrName: CreateCustomerInput | string,
  cpfCnpj?: string,
  email?: string
): Promise<string> {
  let payload: Record<string, any>;

  if (typeof customerOrName === "object" && customerOrName !== null) {
    payload = { ...customerOrName };
  } else {
    payload = {
      name: customerOrName,
      cpfCnpj: cpfCnpj || "",
      email: email || "",
    };
  }

  // Validação básica dos campos obrigatórios
  if (!payload.name) {
    throw new Error("O nome do cliente é obrigatório para cadastro no Asaas.");
  }
  if (!payload.cpfCnpj) {
    throw new Error("O CPF/CNPJ do cliente é obrigatório para cadastro no Asaas.");
  }
  if (!payload.email) {
    throw new Error("O e-mail do cliente é obrigatório para cadastro no Asaas.");
  }

  const response = await asaasClient.post<{ id: string }>("/customers", payload);

  if (!response.data?.id) {
    throw new Error("Asaas não retornou um ID de cliente válido.");
  }

  return response.data.id;
}

/**
 * 2) createSubscription:
 * Recebe o ID do cliente, valor, tipo de pagamento e envia para POST /v3/subscriptions
 * com ciclo mensal (MONTHLY).
 * 
 * Suporta assinatura posicional ou por objeto:
 * - createSubscription(customerId, value, billingType, options?)
 * - createSubscription({ customer, value, billingType, nextDueDate?, ... })
 * 
 * @param customerIdOrInput ID do cliente (string) OU objeto de opções
 * @param value Valor da assinatura mensal
 * @param billingType Tipo de pagamento ("CREDIT_CARD", "PIX", "BOLETO", etc.)
 * @param extraOptions Opções adicionais (nextDueDate, creditCard, etc.)
 * @returns Resposta com dados da assinatura criada no Asaas
 */
export async function createSubscription(
  customerIdOrInput: string | CreateSubscriptionInput,
  value?: number,
  billingType?: "CREDIT_CARD" | "PIX" | "BOLETO" | "UNDEFINED" | string,
  extraOptions: Partial<CreateSubscriptionInput> = {}
): Promise<any> {
  let payload: Record<string, any>;

  if (typeof customerIdOrInput === "object" && customerIdOrInput !== null) {
    payload = {
      ...customerIdOrInput,
      cycle: "MONTHLY", // Ciclo mensal obrigatório conforme especificação
    };
  } else {
    payload = {
      customer: customerIdOrInput,
      value: value,
      billingType: billingType,
      cycle: "MONTHLY", // Ciclo mensal obrigatório conforme especificação
      ...extraOptions,
    };
  }

  // Validações dos campos fundamentais
  if (!payload.customer) {
    throw new Error("O ID do cliente (customer) é obrigatório para criar a assinatura.");
  }
  if (payload.value === undefined || payload.value === null || isNaN(Number(payload.value))) {
    throw new Error("O valor da assinatura (value) é obrigatório e deve ser numérico.");
  }
  if (!payload.billingType) {
    throw new Error("O tipo de pagamento (billingType) é obrigatório para criar a assinatura.");
  }

  // Se a data do primeiro vencimento não for fornecida, define para hoje (formato YYYY-MM-DD)
  if (!payload.nextDueDate) {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, "0");
    const dd = String(today.getDate()).padStart(2, "0");
    payload.nextDueDate = `${yyyy}-${mm}-${dd}`;
  }

  const response = await asaasClient.post("/subscriptions", payload);
  return response.data;
}

export default {
  asaasClient,
  createCustomer,
  createSubscription,
};
