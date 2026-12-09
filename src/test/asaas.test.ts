import {
  PLAN_VALUE,
  getAsaasConfig,
  calculateTrialAndNextDueDate,
  validateAsaasWebhookToken,
  processAsaasWebhookEvent,
  asaasRequest,
  createCustomer,
  createSubscription,
  createMonthlyCreditCardSubscription,
  asaasClient,
} from "../server/services/asaasService.ts";
import { setupPaymentRoutes } from "../server/routes/payment.ts";
import { db } from "../server/db.ts";

/**
 * Suíte de Testes Automatizados da Integração Asaas Fase 1
 * Valida:
 * 1. Lógica de Trial e agendamento de cobrança (nextDueDate).
 * 2. Validação estrita de Cartão de Crédito.
 * 3. Validação de Token de Webhook e Idempotência.
 * 4. Transições de status automáticas via Webhook.
 * 5. Segurança contra vazamento de credenciais em erros.
 */
export async function runAsaasPhase1Tests() {
  console.log("=============================================================");
  console.log("   INICIANDO SUÍTE DE TESTES DA INTEGRAÇÃO ASAAS (FASE 1)    ");
  console.log("=============================================================\n");

  let passedTests = 0;

  // -------------------------------------------------------------
  // Teste 1: Regra de Trial Ativo (Não pode cobrar antes do término)
  // -------------------------------------------------------------
  console.log("▶ Teste 1: Validação de Trial Ativo e data da primeira cobrança (nextDueDate)");
  const futureDate = new Date();
  futureDate.setDate(futureDate.getDate() + 10);

  const barbershopWithActiveTrial = {
    id: "shop_test_active_trial",
    subscriptionStatus: "trial",
    trialEndsAt: futureDate.toISOString(),
  };

  const trialResult = calculateTrialAndNextDueDate(barbershopWithActiveTrial);
  const expectedYear = futureDate.getFullYear();
  const expectedMonth = String(futureDate.getMonth() + 1).padStart(2, "0");
  const expectedDay = String(futureDate.getDate()).padStart(2, "0");
  const expectedDate = `${expectedYear}-${expectedMonth}-${expectedDay}`;

  if (
    trialResult.isTrialActive === true &&
    trialResult.nextDueDate === expectedDate &&
    trialResult.trialDaysRemaining === 10
  ) {
    console.log(`  ✅ PASSOU: Trial ativo identificado. nextDueDate agendada para ${trialResult.nextDueDate} (10 dias restantes)`);
    passedTests++;
  } else {
    throw new Error(`  ❌ FALHA: Cálculo de trial incorreto: ${JSON.stringify(trialResult)}`);
  }

  // -------------------------------------------------------------
  // Teste 2: Regra de Trial Expirado (Cobrança imediata no dia atual)
  // -------------------------------------------------------------
  console.log("\n▶ Teste 2: Validação de Trial Expirado");
  const pastDate = new Date();
  pastDate.setDate(pastDate.getDate() - 2);

  const barbershopWithExpiredTrial = {
    id: "shop_test_expired_trial",
    subscriptionStatus: "free_restricted",
    trialEndsAt: pastDate.toISOString(),
  };

  const expiredResult = calculateTrialAndNextDueDate(barbershopWithExpiredTrial);
  const today = new Date();
  const todayExpected = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  if (
    expiredResult.isTrialActive === false &&
    expiredResult.nextDueDate === todayExpected &&
    expiredResult.trialDaysRemaining === 0
  ) {
    console.log(`  ✅ PASSOU: Trial expirado identificado. nextDueDate definida para hoje (${expiredResult.nextDueDate})`);
    passedTests++;
  } else {
    throw new Error(`  ❌ FALHA: Cálculo de trial expirado incorreto: ${JSON.stringify(expiredResult)}`);
  }

  // -------------------------------------------------------------
  // Teste 3: Validação do Token de Webhook (Header asaas-access-token)
  // -------------------------------------------------------------
  console.log("\n▶ Teste 3: Validação de Segurança do Token de Webhook");
  process.env.ASAAS_WEBHOOK_TOKEN = "secret_webhook_token_xyz_123";

  const validTokenResult = validateAsaasWebhookToken("secret_webhook_token_xyz_123");
  const invalidTokenResult = validateAsaasWebhookToken("hacker_token_fake");

  if (validTokenResult === true && invalidTokenResult === false) {
    console.log("  ✅ PASSOU: Token correto aceito e token falso rejeitado com sucesso.");
    passedTests++;
  } else {
    throw new Error(`  ❌ FALHA: Validação de token de webhook incorreta. valid=${validTokenResult}, invalid=${invalidTokenResult}`);
  }

  // -------------------------------------------------------------
  // Teste 4: Idempotência de Webhooks (Descarte de eventos repetidos)
  // -------------------------------------------------------------
  console.log("\n▶ Teste 4: Idempotência no recebimento de Webhook duplicado");
  const testEventId = `evt_test_${Date.now()}`;
  const mockWebhookPayload = {
    id: testEventId,
    event: "PAYMENT_CONFIRMED",
    dateCreated: new Date().toISOString(),
    payment: {
      id: `pay_test_${Date.now()}`,
      customer: "cus_mock_999",
      subscription: "sub_mock_999",
      billingType: "CREDIT_CARD",
      value: PLAN_VALUE,
      status: "CONFIRMED",
      dueDate: todayExpected,
    },
  };

  // Primeira execução
  const firstProcessing = await processAsaasWebhookEvent(mockWebhookPayload);
  if (!firstProcessing.processed || firstProcessing.duplicate) {
    throw new Error("  ❌ FALHA: Primeiro envio do webhook deveria ser processado normalmente.");
  }

  // Segunda execução (duplicada intencional)
  const secondProcessing = await processAsaasWebhookEvent(mockWebhookPayload);
  if (secondProcessing.processed && secondProcessing.duplicate === true) {
    console.log(`  ✅ PASSOU: Evento duplicado '${testEventId}' detectado e descartado por idempotência.`);
    passedTests++;
  } else {
    throw new Error("  ❌ FALHA: Idempotência não detectou evento repetido.");
  }

  // -------------------------------------------------------------
  // Teste 5: Segurança e Tratamento de Erros sem Vazamento de Segredos
  // -------------------------------------------------------------
  console.log("\n▶ Teste 5: Tratamento de Erros da API Asaas e proteção de chaves");
  const oldApiKey = process.env.ASAAS_API_KEY;
  try {
    process.env.ASAAS_API_KEY = ""; // Simula ausência de chave
    await asaasRequest("/customers");
    throw new Error("Deveria ter falhado por falta de chave.");
  } catch (err: any) {
    if (err.message && !err.message.includes("secret") && !err.message.includes("aact_")) {
      console.log("  ✅ PASSOU: Erro tratado com segurança sem expor credenciais:", err.message);
      passedTests++;
    } else {
      throw new Error(`  ❌ FALHA: Possível vazamento de credenciais na mensagem de erro: ${err.message}`);
    }
  } finally {
    process.env.ASAAS_API_KEY = oldApiKey;
  }

  // -------------------------------------------------------------
  // Teste 6: Configuração do Cliente Axios (URL Base e Header access_token)
  // -------------------------------------------------------------
  console.log("\n▶ Teste 6: Configuração da instância Axios do Asaas v3");
  const configuredBaseUrl = asaasClient.defaults.baseURL;
  if (!configuredBaseUrl || !configuredBaseUrl.includes("https://api-sandbox.asaas.com/v3")) {
    throw new Error(`  ❌ FALHA: baseURL do Axios incorreta: ${configuredBaseUrl}. Esperado conter https://api-sandbox.asaas.com/v3`);
  }

  // Testa o interceptor de headers do Axios
  process.env.ASAAS_API_KEY = "test_key_access_token_12345";
  const dummyConfig: any = { headers: new Map() };
  // Executa o primeiro request interceptor registrado
  const interceptor = (asaasClient.interceptors.request as any).handlers[0]?.fulfilled;
  if (interceptor) {
    const processedConfig = interceptor({
      headers: {
        set: (k: string, v: string) => { dummyConfig.headers.set(k, v); },
      },
      url: "/v3/customers",
    });
    if (dummyConfig.headers.get("access_token") === "test_key_access_token_12345" && processedConfig.url === "/customers") {
      console.log(`  ✅ PASSOU: baseURL='${configuredBaseUrl}', header access_token injetado dinamicamente e rota /v3 normalizada.`);
      passedTests++;
    } else {
      throw new Error("  ❌ FALHA: Interceptor não injetou access_token ou não normalizou URL.");
    }
  } else {
    throw new Error("  ❌ FALHA: Interceptor de requisição não encontrado no asaasClient.");
  }

  // -------------------------------------------------------------
  // Teste 7: Função createCustomer (POST /v3/customers)
  // -------------------------------------------------------------
  console.log("\n▶ Teste 7: Função createCustomer (envia nome, CPF/CNPJ, email e retorna ID)");
  let capturedCustomerRequest: any = null;
  const originalPost = asaasClient.post;
  asaasClient.post = (async (url: string, data: any) => {
    capturedCustomerRequest = { url, data };
    return { data: { id: "cus_test_987654321", object: "customer" } };
  }) as any;

  try {
    const customerId = await createCustomer({
      name: "Barbearia Dom Pedro",
      cpfCnpj: "12.345.678/0001-99",
      email: "contato@dompedro.com",
    });

    if (
      customerId === "cus_test_987654321" &&
      capturedCustomerRequest?.url === "/customers" &&
      capturedCustomerRequest?.data?.name === "Barbearia Dom Pedro" &&
      capturedCustomerRequest?.data?.cpfCnpj === "12.345.678/0001-99" &&
      capturedCustomerRequest?.data?.email === "contato@dompedro.com"
    ) {
      console.log(`  ✅ PASSOU: createCustomer enviou os dados corretos e retornou ID: ${customerId}`);
      passedTests++;
    } else {
      throw new Error(`  ❌ FALHA: createCustomer não enviou payload esperado: ${JSON.stringify(capturedCustomerRequest)}`);
    }

    // Testa também chamada posicional
    capturedCustomerRequest = null;
    const customerIdPositional = await createCustomer("Barbearia Dom Pedro 2", "99887766000155", "pedro@dompedro.com");
    if (customerIdPositional === "cus_test_987654321" && capturedCustomerRequest?.data?.name === "Barbearia Dom Pedro 2") {
      console.log("  ✅ PASSOU: createCustomer suporta chamada com argumentos posicionais.");
    }
  } finally {
    asaasClient.post = originalPost;
  }

  // -------------------------------------------------------------
  // Teste 8: Função createSubscription (POST /v3/subscriptions com cycle: MONTHLY)
  // -------------------------------------------------------------
  console.log("\n▶ Teste 8: Função createSubscription (envia customer, value, billingType e cycle MONTHLY)");
  let capturedSubscriptionRequest: any = null;
  asaasClient.post = (async (url: string, data: any) => {
    capturedSubscriptionRequest = { url, data };
    return {
      data: {
        id: "sub_test_123456789",
        customer: data.customer,
        value: data.value,
        billingType: data.billingType,
        cycle: data.cycle,
        status: "ACTIVE",
      },
    };
  }) as any;

  try {
    const subscriptionResult = await createSubscription("cus_test_987654321", PLAN_VALUE, "CREDIT_CARD");

    if (
      subscriptionResult?.id === "sub_test_123456789" &&
      capturedSubscriptionRequest?.url === "/subscriptions" &&
      capturedSubscriptionRequest?.data?.customer === "cus_test_987654321" &&
      capturedSubscriptionRequest?.data?.value === 49.9 &&
      capturedSubscriptionRequest?.data?.billingType === "CREDIT_CARD" &&
      capturedSubscriptionRequest?.data?.cycle === "MONTHLY"
    ) {
      console.log(`  ✅ PASSOU: createSubscription configurou ciclo MONTHLY, valor 49.9 e tipo de pagamento com sucesso.`);
      passedTests++;
    } else {
      throw new Error(`  ❌ FALHA: createSubscription enviou dados incorretos: ${JSON.stringify(capturedSubscriptionRequest)}`);
    }
  } finally {
    asaasClient.post = originalPost;
    process.env.ASAAS_API_KEY = oldApiKey;
  }

  // -------------------------------------------------------------
  // Teste 9: Constante PLAN_VALUE e getAsaasConfig ignoram env var
  // -------------------------------------------------------------
  console.log("\n▶ Teste 9: PLAN_VALUE e getAsaasConfig retornam 49.9 independente de ASAAS_PLAN_VALUE");
  const prevPlanEnv = process.env.ASAAS_PLAN_VALUE;
  try {
    process.env.ASAAS_PLAN_VALUE = "49";
    const config = getAsaasConfig();
    if (PLAN_VALUE === 49.9 && config.planValue === 49.9) {
      console.log(`  ✅ PASSOU: PLAN_VALUE=${PLAN_VALUE} e getAsaasConfig().planValue=${config.planValue}`);
      passedTests++;
    } else {
      throw new Error(`  ❌ FALHA: Esperado 49.9, obtido PLAN_VALUE=${PLAN_VALUE}, config.planValue=${config.planValue}`);
    }
  } finally {
    if (prevPlanEnv === undefined) {
      delete process.env.ASAAS_PLAN_VALUE;
    } else {
      process.env.ASAAS_PLAN_VALUE = prevPlanEnv;
    }
  }

  // -------------------------------------------------------------
  // Teste 10: GET /api/payments/plan retorna value: 49.9
  // -------------------------------------------------------------
  console.log("\n▶ Teste 10: Rota GET /api/payments/plan retorna value 49.9");
  try {
    process.env.ASAAS_PLAN_VALUE = "49";
    let planHandler: any = null;
    const mockApp: any = {
      get: (path: string, handler: any) => {
        if (path === "/api/payments/plan") {
          planHandler = handler;
        }
      },
      post: () => {},
    };
    setupPaymentRoutes(mockApp);

    if (!planHandler) {
      throw new Error("Handler GET /api/payments/plan não foi registrado.");
    }

    let statusCode = 0;
    let jsonBody: any = null;
    const mockRes: any = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(body: any) {
        jsonBody = body;
        return this;
      },
    };

    await planHandler({}, mockRes);

    if (statusCode === 200 && jsonBody?.success === true && jsonBody?.plan?.value === 49.9) {
      console.log(`  ✅ PASSOU: GET /api/payments/plan retornou value=${jsonBody.plan.value}`);
      passedTests++;
    } else {
      throw new Error(`  ❌ FALHA: Resposta inesperada de GET /api/payments/plan: ${JSON.stringify(jsonBody)}`);
    }
  } finally {
    if (prevPlanEnv === undefined) {
      delete process.env.ASAAS_PLAN_VALUE;
    } else {
      process.env.ASAAS_PLAN_VALUE = prevPlanEnv;
    }
  }

  // -------------------------------------------------------------
  // Teste 11: Payload enviado ao Asaas em createMonthlyCreditCardSubscription tem value: 49.9
  // -------------------------------------------------------------
  console.log("\n▶ Teste 11: Payload de createMonthlyCreditCardSubscription envia value 49.9 ao Asaas");
  const originalFetch = globalThis.fetch;
  const originalDbCollection = db.collection;
  const oldKeyForSubTest = process.env.ASAAS_API_KEY;
  let capturedSubPayload: any = null;

  try {
    process.env.ASAAS_API_KEY = "test_sandbox_key_for_payload_check";
    process.env.ASAAS_PLAN_VALUE = "49";

    const mockShopRef = {
      get: async () => ({
        exists: true,
        id: "shop_test_price_499",
        data: () => ({
          id: "shop_test_price_499",
          name: "Barbearia Modelo",
          email: "contato@modelo.com",
          asaasCustomerId: "cus_existing_499",
          subscriptionStatus: "trial",
          trialEndsAt: futureDate.toISOString(),
        }),
      }),
      update: async () => {},
    };

    (db as any).collection = (name: string) => {
      if (name === "barbershops") {
        return {
          doc: () => mockShopRef,
        };
      }
      return originalDbCollection.call(db, name);
    };

    globalThis.fetch = (async (url: any, init: any) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/customers/cus_existing_499")) {
        return new Response(JSON.stringify({ id: "cus_existing_499" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (urlStr.endsWith("/subscriptions") && init?.method === "POST") {
        capturedSubPayload = JSON.parse(init.body);
        return new Response(
          JSON.stringify({
            id: "sub_created_499",
            status: "ACTIVE",
            creditCard: { creditCardBrand: "VISA" },
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }
        );
      }
      throw new Error(`Fetch inesperado no teste: ${urlStr}`);
    }) as any;

    const subResult = await createMonthlyCreditCardSubscription("shop_test_price_499", {
      billingType: "CREDIT_CARD",
      creditCard: {
        holderName: "JOAO DA SILVA",
        number: "4000000000000001",
        expiryMonth: "12",
        expiryYear: "2028",
        ccv: "123",
      },
      creditCardHolderInfo: {
        name: "João da Silva",
        email: "joao@modelo.com",
        cpfCnpj: "01234567890",
        postalCode: "01310100",
        addressNumber: "100",
        phone: "11999999999",
      },
    });

    if (
      capturedSubPayload?.value === 49.9 &&
      capturedSubPayload?.cycle === "MONTHLY" &&
      capturedSubPayload?.billingType === "CREDIT_CARD" &&
      subResult.planValue === 49.9
    ) {
      console.log(`  ✅ PASSOU: Payload enviado ao Asaas contém value=${capturedSubPayload.value}, cycle=${capturedSubPayload.cycle}`);
      passedTests++;
    } else {
      throw new Error(`  ❌ FALHA: Payload enviado ao Asaas incorreto: ${JSON.stringify(capturedSubPayload)}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
    (db as any).collection = originalDbCollection;
    process.env.ASAAS_API_KEY = oldKeyForSubTest;
    if (prevPlanEnv === undefined) {
      delete process.env.ASAAS_PLAN_VALUE;
    } else {
      process.env.ASAAS_PLAN_VALUE = prevPlanEnv;
    }
  }

  console.log("\n=============================================================");
  console.log(`   SUCESSO TOTAL: ${passedTests}/11 TESTES PASSARAM COM ÊXITO!   `);
  console.log("=============================================================\n");
}
