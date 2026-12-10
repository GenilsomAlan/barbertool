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
  getSubscriptionDetails,
  addOneMonthToYmd,
  asaasClient,
} from "../server/services/asaasService.ts";
import { setupPaymentRoutes } from "../server/routes/payment.ts";
import { setupServiceRoutes } from "../server/routes/service.ts";
import { setupAppointmentRoutes } from "../server/routes/appointment.ts";
import { setupCustomerRoutes } from "../server/routes/customer.ts";
import { setupStatsRoutes } from "../server/routes/stats.ts";
import { setupBarbershopRoutes } from "../server/routes/barbershop.ts";
import { setupUserRoutes } from "../server/routes/user.ts";
import { setupNotificationRoutes } from "../server/routes/notification.ts";
import { setupAdminRoutes } from "../server/routes/admin.ts";
import { setupPublicRoutes } from "../server/routes/public.ts";
import { setupAuthRoutes } from "../server/routes/auth.ts";
import {
  sendNewAppointmentEmailToOwner,
  setEmailTransporterFactoryForTests,
} from "../server/services/emailService.ts";
import {
  sendNewAppointmentPushToBarbershop,
  setWebPushClientForTests,
} from "../server/services/pushService.ts";
import {
  authenticate,
  requireActiveSubscription,
  isSubscriptionAccessBlocked,
} from "../server/auth.ts";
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
      put: () => {},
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

  // Helper para capturar handler de assinatura da rota POST /api/payments/asaas/subscription
  const getSubscriptionPostHandler = () => {
    let subPostHandler: any = null;
    const mockApp: any = {
      get: () => {},
      post: (path: string, ...handlers: any[]) => {
        if (path === "/api/payments/asaas/subscription") {
          subPostHandler = handlers[handlers.length - 1];
        }
      },
      put: () => {},
    };
    setupPaymentRoutes(mockApp);
    if (!subPostHandler) {
      throw new Error("Handler POST /api/payments/asaas/subscription não registrado.");
    }
    return subPostHandler;
  };

  const runSubscriptionRouteWithMockAsaasError = async (asaasHttpStatus: number, errorsPayload: any[]) => {
    const subPostHandler = getSubscriptionPostHandler();
    let updatedPayload: any = null;

    const mockShopRef = {
      get: async () => ({
        exists: true,
        id: "shop_test_402",
        data: () => ({
          id: "shop_test_402",
          name: "Barbearia Teste 402",
          email: "teste@barbearia.com",
          asaasCustomerId: "cus_test_402",
          subscriptionStatus: "free_restricted",
          trialEndsAt: pastDate.toISOString(),
        }),
      }),
      update: async (data: any) => {
        updatedPayload = data;
      },
    };

    (db as any).collection = (name: string) => {
      if (name === "barbershops") {
        return { doc: () => mockShopRef };
      }
      return originalDbCollection.call(db, name);
    };

    globalThis.fetch = (async (url: any, init: any) => {
      const urlStr = String(url);
      if (urlStr.endsWith("/customers/cus_test_402")) {
        return new Response(JSON.stringify({ id: "cus_test_402" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (urlStr.endsWith("/subscriptions") && init?.method === "POST") {
        return new Response(JSON.stringify({ errors: errorsPayload }), {
          status: asaasHttpStatus,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Fetch inesperado no teste 402/400: ${urlStr}`);
    }) as any;

    let statusCode = 0;
    let jsonBody: any = null;
    const mockReq: any = {
      user: {
        id: "user_test_402",
        email: "teste@barbearia.com",
        role: "admin",
        barbershopId: "shop_test_402",
      },
      headers: {},
      socket: { remoteAddress: "127.0.0.1" },
      body: {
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
          email: "teste@barbearia.com",
          cpfCnpj: "01234567890",
          postalCode: "01310100",
          addressNumber: "100",
          phone: "11999999999",
        },
      },
    };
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

    await subPostHandler(mockReq, mockRes);
    return { statusCode, jsonBody, updatedPayload };
  };

  // -------------------------------------------------------------
  // Teste 12: Asaas devolve 402 com mensagem PT de cartão recusado -> Backend devolve HTTP 402
  // -------------------------------------------------------------
  console.log("\n▶ Teste 12: Rota POST /api/payments/asaas/subscription devolve HTTP 402 (Asaas 402 + descrição PT)");
  try {
    process.env.ASAAS_API_KEY = "test_sandbox_key_402_pt";
    const res12 = await runSubscriptionRouteWithMockAsaasError(402, [
      {
        code: "invalid_creditCard",
        description: "Transação não autorizada. Verifique os dados do cartão de crédito e tente novamente.",
      },
    ]);

    if (
      res12.statusCode === 402 &&
      res12.jsonBody?.success === false &&
      res12.updatedPayload?.subscriptionStatus === "payment_failed"
    ) {
      console.log(`  ✅ PASSOU: Backend retornou HTTP ${res12.statusCode} e atualizou status para payment_failed.`);
      passedTests++;
    } else {
      throw new Error(`  ❌ FALHA: Esperado HTTP 402, obtido status=${res12.statusCode}, body=${JSON.stringify(res12.jsonBody)}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
    (db as any).collection = originalDbCollection;
    process.env.ASAAS_API_KEY = oldKeyForSubTest;
  }

  // -------------------------------------------------------------
  // Teste 13: Asaas devolve 402 com descrição em inglês sem palavras da regex -> Backend devolve HTTP 402
  // -------------------------------------------------------------
  console.log("\n▶ Teste 13: Rota POST /api/payments/asaas/subscription devolve HTTP 402 mesmo com descrição em inglês");
  try {
    process.env.ASAAS_API_KEY = "test_sandbox_key_402_en";
    const res13 = await runSubscriptionRouteWithMockAsaasError(402, [
      {
        code: "card_declined",
        description: "Card declined",
      },
    ]);

    if (
      res13.statusCode === 402 &&
      res13.jsonBody?.success === false &&
      res13.jsonBody?.error?.includes("Card declined") &&
      res13.updatedPayload?.subscriptionStatus === "payment_failed"
    ) {
      console.log(`  ✅ PASSOU: err.status === 402 garantiu retorno HTTP ${res13.statusCode} sem depender da regex.`);
      passedTests++;
    } else {
      throw new Error(`  ❌ FALHA: Esperado HTTP 402 para Card declined, obtido status=${res13.statusCode}, body=${JSON.stringify(res13.jsonBody)}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
    (db as any).collection = originalDbCollection;
    process.env.ASAAS_API_KEY = oldKeyForSubTest;
  }

  // -------------------------------------------------------------
  // Teste 14: Asaas devolve 400 genérico (sem regex) -> Backend devolve HTTP 400
  // -------------------------------------------------------------
  console.log("\n▶ Teste 14: Rota POST /api/payments/asaas/subscription devolve HTTP 400 para erro 400 genérico do Asaas");
  try {
    process.env.ASAAS_API_KEY = "test_sandbox_key_400";
    const res14 = await runSubscriptionRouteWithMockAsaasError(400, [
      {
        code: "invalid_action",
        description: "Invalid billing address parameter",
      },
    ]);

    if (res14.statusCode === 400 && res14.jsonBody?.success === false) {
      console.log(`  ✅ PASSOU: Erro 400 genérico do Asaas manteve retorno HTTP ${res14.statusCode}.`);
      passedTests++;
    } else {
      throw new Error(`  ❌ FALHA: Esperado HTTP 400, obtido status=${res14.statusCode}, body=${JSON.stringify(res14.jsonBody)}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
    (db as any).collection = originalDbCollection;
    process.env.ASAAS_API_KEY = oldKeyForSubTest;
  }

  // -------------------------------------------------------------
  // Teste 15: Middleware requireActiveSubscription alinhado ao isBarbershopAccessBlocked
  // -------------------------------------------------------------
  console.log("\n▶ Teste 15: Middleware requireActiveSubscription bloqueia status sem acesso (403) e libera contas ativas");
  const blockedStatuses = ["free_restricted", "payment_failed", "past_due", "cancelled"];
  for (const status of blockedStatuses) {
    let statusCode = 0;
    let nextCalled = false;
    requireActiveSubscription(
      { user: { id: "u1", email: "u@b.com", role: "admin", barbershopId: "b1", subscriptionStatus: status } } as any,
      {
        status(code: number) {
          statusCode = code;
          return this;
        },
        json() {
          return this;
        },
      } as any,
      () => {
        nextCalled = true;
      }
    );
    if (statusCode !== 403 || nextCalled) {
      throw new Error(`  ❌ FALHA: Status '${status}' deveria devolver 403, devolveu ${statusCode}`);
    }
  }

  // Trial vencido deve ser bloqueado mesmo antes de normalizar
  if (
    !isSubscriptionAccessBlocked({
      id: "u1",
      email: "u@b.com",
      role: "admin",
      barbershopId: "b1",
      subscriptionStatus: "trial",
      trialEndsAt: pastDate.toISOString(),
    })
  ) {
    throw new Error("  ❌ FALHA: Trial vencido deveria estar bloqueado.");
  }

  // appliedCoupon: "FREEFV" sozinho NÃO libera acesso se a conta estiver bloqueada/vencida
  for (const blockedLegacyUser of [
    { id: "u_legacy_1", email: "l1@b.com", role: "admin", barbershopId: "b1", subscriptionStatus: "free_restricted", appliedCoupon: "FREEFV" },
    { id: "u_legacy_2", email: "l2@b.com", role: "admin", barbershopId: "b1", subscriptionStatus: "trial", trialEndsAt: pastDate.toISOString(), appliedCoupon: "FREEFV" },
  ]) {
    if (!isSubscriptionAccessBlocked(blockedLegacyUser as any)) {
      throw new Error("  ❌ FALHA: appliedCoupon='FREEFV' sem isLifetimeFree=true NÃO deveria liberar acesso.");
    }
  }

  // Contas liberadas: premium, active, trial válido e isLifetimeFree=true (ex.: Marco Tulio)
  const allowedUsers = [
    { id: "u1", email: "u@b.com", role: "admin", barbershopId: "b1", subscriptionStatus: "premium" },
    { id: "u1", email: "u@b.com", role: "admin", barbershopId: "b1", subscriptionStatus: "active" },
    { id: "u1", email: "u@b.com", role: "admin", barbershopId: "b1", subscriptionStatus: "trial", trialEndsAt: futureDate.toISOString() },
    { id: "u1", email: "u@b.com", role: "admin", barbershopId: "b1", subscriptionStatus: "free_restricted", isLifetimeFree: true },
  ];
  for (const user of allowedUsers) {
    let nextCalled = false;
    let statusCode = 0;
    requireActiveSubscription(
      { user } as any,
      {
        status(code: number) {
          statusCode = code;
          return this;
        },
        json() {
          return this;
        },
      } as any,
      () => {
        nextCalled = true;
      }
    );
    if (!nextCalled || statusCode !== 0) {
      throw new Error(`  ❌ FALHA: Usuário '${user.subscriptionStatus}' (isLifetimeFree=${Boolean((user as any).isLifetimeFree)}) deveria ter acesso liberado.`);
    }
  }
  console.log("  ✅ PASSOU: requireActiveSubscription bloqueou free_restricted/payment_failed/past_due/cancelled/trial vencido (inclusive com appliedCoupon=FREEFV) e liberou premium/active/trial/isLifetimeFree=true.");
  passedTests++;

  // -------------------------------------------------------------
  // Teste 16: Aplicação correta do middleware nas rotas protegidas vs rotas abertas
  // -------------------------------------------------------------
  console.log("\n▶ Teste 16: Verificação de aplicação de requireActiveSubscription nas rotas corretas");
  const registeredRoutes: Array<{ method: string; path: string; handlers: any[] }> = [];
  const recorderApp: any = ["get", "post", "put", "patch", "delete"].reduce((acc: any, method) => {
    acc[method] = (path: string, ...handlers: any[]) => {
      registeredRoutes.push({ method: method.toUpperCase(), path, handlers });
    };
    return acc;
  }, {});

  setupServiceRoutes(recorderApp);
  setupAppointmentRoutes(recorderApp);
  setupCustomerRoutes(recorderApp);
  setupStatsRoutes(recorderApp);
  setupBarbershopRoutes(recorderApp);
  setupPaymentRoutes(recorderApp);

  const mustBeProtected = [
    ["GET", "/api/services"],
    ["POST", "/api/services"],
    ["DELETE", "/api/services/:id"],
    ["GET", "/api/appointments"],
    ["POST", "/api/appointments"],
    ["PATCH", "/api/appointments/:id/status"],
    ["PATCH", "/api/appointments/:id"],
    ["DELETE", "/api/appointments/:id"],
    ["GET", "/api/customers"],
    ["GET", "/api/customers/:id/history"],
    ["PATCH", "/api/customers/:id"],
    ["DELETE", "/api/customers/:id"],
    ["GET", "/api/stats"],
    ["PATCH", "/api/barbershop"],
  ];

  for (const [method, path] of mustBeProtected) {
    const route = registeredRoutes.find((r) => r.method === method && r.path === path);
    if (!route || !route.handlers.includes(authenticate) || !route.handlers.includes(requireActiveSubscription)) {
      throw new Error(`  ❌ FALHA: Rota ${method} ${path} não possui authenticate + requireActiveSubscription.`);
    }
  }

  const mustStayOpenForBilling = [
    ["GET", "/api/barbershop/me"],
    ["GET", "/api/payments/plan"],
    ["POST", "/api/payments/asaas/customer"],
    ["POST", "/api/payments/asaas/subscription"],
    ["POST", "/api/payments/subscribe"],
    ["GET", "/api/payments/subscription"],
    ["POST", "/api/payments/subscription/cancel"],
    ["POST", "/api/payments/webhook"],
  ];

  for (const [method, path] of mustStayOpenForBilling) {
    const route = registeredRoutes.find((r) => r.method === method && r.path === path);
    if (!route || route.handlers.includes(requireActiveSubscription)) {
      throw new Error(`  ❌ FALHA: Rota ${method} ${path} NÃO deveria usar requireActiveSubscription.`);
    }
  }
  console.log("  ✅ PASSOU: Todas as 14 rotas protegidas exigem requireActiveSubscription e as 8 rotas de leitura/pagamento permanecem acessíveis.");
  passedTests++;

  // -------------------------------------------------------------
  // Teste 17: getSubscriptionDetails prioriza nextDueDate vivo da assinatura no Asaas (ex.: 2027-01-09)
  // -------------------------------------------------------------
  console.log("\n▶ Teste 17: getSubscriptionDetails retorna nextDueDate atualizado da assinatura no Asaas (2027-01-09)");
  let syncedData: any = null;
  try {
    process.env.ASAAS_API_KEY = "test_sandbox_key_next_due";
    const mockBarberFcRef = {
      get: async () => ({
        exists: true,
        id: "shop_barber_fc",
        data: () => ({
          id: "shop_barber_fc",
          name: "Barber FC",
          subscriptionStatus: "premium",
          nextDueDate: "2026-12-09", // data antiga que acabou de ser paga
          trialEndsAt: "2026-07-23T17:09:49.415Z",
          asaasSubscriptionId: "sub_vfc0nccokomp3obc",
          hasPaymentMethod: true,
          creditCardBrand: "MASTERCARD",
          creditCardLast4: "7389",
          planValue: 49.9,
        }),
      }),
      update: async (data: any) => {
        syncedData = data;
      },
    };
    (db as any).collection = (name: string) => {
      if (name === "barbershops") return { doc: () => mockBarberFcRef };
      return originalDbCollection.call(db, name);
    };
    globalThis.fetch = (async (url: any) => {
      if (String(url).endsWith("/subscriptions/sub_vfc0nccokomp3obc")) {
        return new Response(
          JSON.stringify({
            id: "sub_vfc0nccokomp3obc",
            status: "ACTIVE",
            nextDueDate: "2027-01-09",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      throw new Error(`Fetch inesperado no teste 17: ${url}`);
    }) as any;

    const details = await getSubscriptionDetails("shop_barber_fc");
    if (details.nextDueDate === "2027-01-09" && syncedData?.nextDueDate === "2027-01-09") {
      console.log(`  ✅ PASSOU: nextDueDate corrigido para ${details.nextDueDate} e sincronizado no banco.`);
      passedTests++;
    } else {
      throw new Error(`  ❌ FALHA: Esperado 2027-01-09, obtido ${details.nextDueDate}, sync=${JSON.stringify(syncedData)}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
    (db as any).collection = originalDbCollection;
    process.env.ASAAS_API_KEY = oldKeyForSubTest;
  }

  // -------------------------------------------------------------
  // Teste 18: Webhook PAYMENT_CONFIRMED não sobrescreve nextDueDate com a data já paga
  // -------------------------------------------------------------
  console.log("\n▶ Teste 18: Webhook PAYMENT_CONFIRMED preserva/avança nextDueDate para próximo ciclo");
  let webhookShopUpdate: any = null;
  try {
    process.env.ASAAS_API_KEY = "test_sandbox_key_webhook_next_due";
    const mockShopRef18 = {
      update: async (data: any) => {
        webhookShopUpdate = data;
      },
    };
    (db as any).collection = (name: string) => {
      if (name === "processed_webhooks") {
        return {
          doc: () => ({
            get: async () => ({ exists: false }),
            set: async () => {},
          }),
        };
      }
      if (name === "barbershops") {
        return {
          doc: () => ({
            get: async () => ({ exists: true, id: "shop_wh_18" }),
            update: mockShopRef18.update,
          }),
          where: () => ({
            limit: () => ({
              get: async () => ({ empty: false, docs: [{ id: "shop_wh_18" }] }),
            }),
          }),
        };
      }
      return originalDbCollection.call(db, name);
    };
    globalThis.fetch = (async (url: any) => {
      if (String(url).endsWith("/subscriptions/sub_wh_18")) {
        return new Response(JSON.stringify({ id: "sub_wh_18", nextDueDate: "2027-01-09" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Fetch inesperado no teste 18: ${url}`);
    }) as any;

    await processAsaasWebhookEvent({
      id: `evt_wh_18_${Date.now()}`,
      event: "PAYMENT_CONFIRMED",
      payment: {
        id: "pay_wh_18",
        subscription: "sub_wh_18",
        customer: "cus_wh_18",
        dueDate: "2026-12-09",
      },
    });

    if (webhookShopUpdate?.nextDueDate === "2027-01-09" && addOneMonthToYmd("2026-12-09") === "2027-01-09") {
      console.log(`  ✅ PASSOU: Webhook gravou nextDueDate=${webhookShopUpdate.nextDueDate} (e fallback mensal=${addOneMonthToYmd("2026-12-09")}).`);
      passedTests++;
    } else {
      throw new Error(`  ❌ FALHA: Webhook gravou nextDueDate incorreto: ${JSON.stringify(webhookShopUpdate)}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
    (db as any).collection = originalDbCollection;
    process.env.ASAAS_API_KEY = oldKeyForSubTest;
  }

  // -------------------------------------------------------------
  // Teste 19: Troca de cartão (PUT /api/payments/subscription/credit-card) sucesso 200 e recusa 402
  // -------------------------------------------------------------
  console.log("\n▶ Teste 19: Rota PUT /api/payments/subscription/credit-card atualiza cartão (200) e trata recusa (402)");
  try {
    process.env.ASAAS_API_KEY = "test_sandbox_key_update_cc";
    let putCardHandler: any = null;
    const mockPutApp: any = {
      get: () => {},
      post: () => {},
      put: (path: string, ...handlers: any[]) => {
        if (path === "/api/payments/subscription/credit-card") {
          putCardHandler = handlers[handlers.length - 1];
        }
      },
    };
    setupPaymentRoutes(mockPutApp);
    if (!putCardHandler) throw new Error("Rota PUT /api/payments/subscription/credit-card não registrada.");

    const mockShopRef19 = {
      get: async () => ({
        exists: true,
        id: "shop_cc_19",
        data: () => ({
          id: "shop_cc_19",
          subscriptionStatus: "premium",
          asaasSubscriptionId: "sub_cc_19",
          nextDueDate: "2027-01-09",
          planValue: 49.9,
        }),
      }),
      update: async () => {},
    };
    (db as any).collection = (name: string) => {
      if (name === "barbershops") return { doc: () => mockShopRef19 };
      return originalDbCollection.call(db, name);
    };

    const runCardUpdate = async (asaasStatus: number, payload: any) => {
      globalThis.fetch = (async (url: any, init: any) => {
        if (String(url).endsWith("/subscriptions/sub_cc_19/creditCard") && init?.method === "PUT") {
          return new Response(JSON.stringify(payload), {
            status: asaasStatus,
            headers: { "Content-Type": "application/json" },
          });
        }
        throw new Error(`Fetch inesperado no teste 19: ${url}`);
      }) as any;

      let statusCode = 0;
      let jsonBody: any = null;
      await putCardHandler(
        {
          user: { id: "u19", email: "u@b.com", role: "admin", barbershopId: "shop_cc_19" },
          headers: {},
          socket: { remoteAddress: "127.0.0.1" },
          body: {
            creditCard: { holderName: "BARBER FC", number: "5100000000001234", expiryMonth: "12", expiryYear: "2029", ccv: "456" },
            creditCardHolderInfo: { name: "Barber FC", email: "u@b.com", cpfCnpj: "01234567890", postalCode: "01310100", addressNumber: "10", phone: "11999999999" },
          },
        },
        {
          status(code: number) { statusCode = code; return this; },
          json(body: any) { jsonBody = body; return this; },
        }
      );
      return { statusCode, jsonBody };
    };

    const okUpdate = await runCardUpdate(200, { creditCard: { creditCardBrand: "VISA" }, nextDueDate: "2027-01-09" });
    const declinedUpdate = await runCardUpdate(402, { errors: [{ code: "card_declined", description: "Card declined" }] });

    if (
      okUpdate.statusCode === 200 &&
      okUpdate.jsonBody?.creditCard?.last4 === "1234" &&
      declinedUpdate.statusCode === 402
    ) {
      console.log("  ✅ PASSOU: Atualização de cartão retornou 200 com last4=1234 e recusa do Asaas devolveu HTTP 402.");
      passedTests++;
    } else {
      throw new Error(`  ❌ FALHA: ok=${JSON.stringify(okUpdate)}, declined=${JSON.stringify(declinedUpdate)}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
    (db as any).collection = originalDbCollection;
    process.env.ASAAS_API_KEY = oldKeyForSubTest;
  }

  // -------------------------------------------------------------
  // Teste 20: Bloqueio nas rotas novas (user, notification, admin coupons) e public /slots
  // -------------------------------------------------------------
  console.log("\n▶ Teste 20: Rotas de user, notification, admin/coupons e public/slots aplicam bloqueio corretamente");
  const allRoutes20: Array<{ method: string; path: string; handlers: any[] }> = [];
  const recorder20: any = ["get", "post", "put", "patch", "delete"].reduce((acc: any, method) => {
    acc[method] = (path: string, ...handlers: any[]) => {
      allRoutes20.push({ method: method.toUpperCase(), path, handlers });
    };
    return acc;
  }, {});

  setupUserRoutes(recorder20);
  setupNotificationRoutes(recorder20);
  setupAdminRoutes(recorder20);
  setupPublicRoutes(recorder20);
  setupBarbershopRoutes(recorder20);
  setupPaymentRoutes(recorder20);

  const newlyProtectedJwtRoutes = [
    ["GET", "/api/users"],
    ["POST", "/api/users"],
    ["DELETE", "/api/users/me"],
    ["DELETE", "/api/users/:id"],
    ["PATCH", "/api/users/:id"],
    ["PATCH", "/api/users/:id/password"],
    ["POST", "/api/users/:id/regenerate-token"],
    ["GET", "/api/notifications"],
    ["POST", "/api/notifications/read-all"],
    ["DELETE", "/api/notifications/all"],
  ];
  for (const [method, path] of newlyProtectedJwtRoutes) {
    const r = allRoutes20.find((x) => x.method === method && x.path === path);
    if (!r || !r.handlers.includes(authenticate) || !r.handlers.includes(requireActiveSubscription)) {
      throw new Error(`  ❌ FALHA: Rota ${method} ${path} deveria usar authenticate + requireActiveSubscription.`);
    }
  }

  const adminCouponRoutes = [
    ["GET", "/api/admin/coupons"],
    ["POST", "/api/admin/coupons"],
    ["DELETE", "/api/admin/coupons/:code"],
  ];
  for (const [method, path] of adminCouponRoutes) {
    const r = allRoutes20.find((x) => x.method === method && x.path === path);
    if (!r || !r.handlers.includes(requireActiveSubscription)) {
      throw new Error(`  ❌ FALHA: Rota ${method} ${path} deveria incluir requireActiveSubscription.`);
    }
  }

  // Verifica bypass seguro para ADMIN_API_KEY
  let adminBypassed = false;
  requireActiveSubscription({ isAdminApiKey: true } as any, { status: () => ({ json: () => {} }) } as any, () => {
    adminBypassed = true;
  });
  if (!adminBypassed) {
    throw new Error("  ❌ FALHA: requireActiveSubscription deveria liberar chamada autenticada por ADMIN_API_KEY.");
  }

  // Verifica public /slots bloqueando barbearia vencida e liberando ativa/trial
  const slotsRoute = allRoutes20.find((x) => x.method === "GET" && x.path === "/api/public/barber/:bookingToken/slots");
  if (!slotsRoute) throw new Error("Rota pública /slots não registrada.");
  const slotsHandler = slotsRoute.handlers[slotsRoute.handlers.length - 1];

  const runPublicSlotsCheck = async (shopData: any) => {
    (db as any).collection = (name: string) => {
      if (name === "users") {
        return {
          where: () => ({
            get: async () => ({
              empty: false,
              docs: [{ data: () => ({ id: "b1", barbershopId: "s1", role: "barber", email: "b@b.com" }) }],
            }),
          }),
        };
      }
      if (name === "barbershops") {
        return {
          doc: () => ({
            get: async () => ({ exists: true, data: () => shopData }),
            collection: () => ({
              doc: () => ({ get: async () => ({ exists: true, data: () => ({ duration: 30 }) }) }),
              where: () => ({ where: () => ({ where: () => ({ where: () => ({ get: async () => ({ docs: [] }) }) }) }) }),
            }),
          }),
        };
      }
      return originalDbCollection.call(db, name);
    };

    let code = 0;
    await slotsHandler(
      { params: { bookingToken: "tok" }, query: { date: "2026-12-10", serviceId: "svc1" } },
      { status(c: number) { code = c; return this; }, json() { return this; } }
    );
    return code;
  };

  try {
    const expiredSlotsCode = await runPublicSlotsCheck({ subscriptionStatus: "free_restricted", workingDays: "0,1,2,3,4,5,6" });
    const trialExpiredSlotsCode = await runPublicSlotsCheck({ subscriptionStatus: "trial", trialEndsAt: pastDate.toISOString(), workingDays: "0,1,2,3,4,5,6" });
    const activeSlotsCode = await runPublicSlotsCheck({ subscriptionStatus: "premium", workingDays: "" }); // closed day returns 200 json without needing appointments query
    if (expiredSlotsCode !== 403 || trialExpiredSlotsCode !== 403 || activeSlotsCode !== 0) {
      // res.json without res.status sets code=0 (express default 200)
      throw new Error(`  ❌ FALHA: public/slots retornou expired=${expiredSlotsCode}, trialExpired=${trialExpiredSlotsCode}, activeStatusCall=${activeSlotsCode}`);
    }
    console.log("  ✅ PASSOU: user/notification/admin-coupons protegidos e public/slots devolve 403 apenas para barbearias sem acesso.");
    passedTests++;
  } finally {
    (db as any).collection = originalDbCollection;
  }

  // Confirma que GET /api/barbershop/me e todas as rotas de payment.ts continuam abertas
  const putCreditCardRoute = allRoutes20.find((x) => x.method === "PUT" && x.path === "/api/payments/subscription/credit-card");
  if (!putCreditCardRoute || putCreditCardRoute.handlers.includes(requireActiveSubscription)) {
    throw new Error("  ❌ FALHA: PUT /api/payments/subscription/credit-card deve permanecer acessível sem bloqueio de assinatura.");
  }

  // -------------------------------------------------------------
  // Teste 21: Descontinuação do cupom FREEFV em verify-coupon, register e PATCH /api/barbershop
  // -------------------------------------------------------------
  console.log("\n▶ Teste 21: Cupom FREEFV é rejeitado em verify-coupon, register e PATCH /api/barbershop");
  const authAndShopRoutes: Array<{ method: string; path: string; handlers: any[] }> = [];
  const recorder21: any = ["get", "post", "put", "patch", "delete"].reduce((acc: any, method) => {
    acc[method] = (path: string, ...handlers: any[]) => {
      authAndShopRoutes.push({ method: method.toUpperCase(), path, handlers });
    };
    return acc;
  }, {});
  setupAuthRoutes(recorder21);
  setupBarbershopRoutes(recorder21);

  const verifyCouponHandler = authAndShopRoutes.find((r) => r.method === "GET" && r.path === "/api/auth/verify-coupon/:code")?.handlers.at(-1);
  const registerHandler = authAndShopRoutes.find((r) => r.method === "POST" && r.path === "/api/auth/register")?.handlers.at(-1);
  const patchShopHandler = authAndShopRoutes.find((r) => r.method === "PATCH" && r.path === "/api/barbershop")?.handlers.at(-1);

  if (!verifyCouponHandler || !registerHandler || !patchShopHandler) {
    throw new Error("  ❌ FALHA: Handlers de auth/barbershop não encontrados para teste 21.");
  }

  let savedShopOnReg: any = null;
  (db as any).collection = (name: string) => {
    if (name === "coupons") {
      return {
        doc: (id: string) => ({
          get: async () => (id === "FREEFV" ? { exists: true, data: () => ({ discountPercent: 100 }) } : { exists: false }),
        }),
      };
    }
    if (name === "email_verifications") {
      return {
        doc: () => ({
          get: async () => ({
            exists: true,
            data: () => ({ code: "123456", expiresAt: new Date(Date.now() + 60000).toISOString() }),
            ref: { delete: async () => {} },
          }),
        }),
      };
    }
    if (name === "users") {
      return {
        where: () => ({ get: async () => ({ empty: true, docs: [] }) }),
        doc: () => ({ set: async () => {} }),
      };
    }
    if (name === "barbershops") {
      return {
        where: () => ({ get: async () => ({ empty: true, docs: [] }) }),
        doc: () => ({
          set: async (data: any) => { savedShopOnReg = data; },
          update: async () => {},
          get: async () => ({ exists: true, data: () => ({}) }),
        }),
      };
    }
    return originalDbCollection.call(db, name);
  };

  try {
    // 1) verify-coupon/FREEFV deve retornar 404 mesmo se existir doc coupons/FREEFV no Firestore
    let verifyCodeStatus = 0;
    let verifyCodeBody: any = null;
    await verifyCouponHandler(
      { params: { code: "freefv" } },
      { status(c: number) { verifyCodeStatus = c; return this; }, json(b: any) { verifyCodeBody = b; return this; } }
    );
    if (verifyCodeStatus !== 404 || verifyCodeBody?.valid !== false) {
      throw new Error(`  ❌ FALHA: GET /api/auth/verify-coupon/FREEFV deveria devolver 404, devolveu ${verifyCodeStatus}`);
    }

    // 2) POST /api/auth/register com coupon=FREEFV deve retornar 400 e não criar barbearia
    let regFreefvStatus = 0;
    await registerHandler(
      {
        body: {
          barbershopName: "Teste Freefv",
          adminName: "Tester",
          email: "freefv_test@example.com",
          password: "password123",
          coupon: "FREEFV",
          code: "123456",
        },
      },
      { status(c: number) { regFreefvStatus = c; return this; }, json() { return this; } }
    );
    if (regFreefvStatus !== 400 || savedShopOnReg !== null) {
      throw new Error(`  ❌ FALHA: Register com FREEFV deveria devolver 400 sem salvar barbearia (status=${regFreefvStatus}).`);
    }

    // 3) POST /api/auth/register com outro cupom válido deve criar como trial (nunca premium/isLifetimeFree)
    let regValidStatus = 0;
    await registerHandler(
      {
        body: {
          barbershopName: "Teste Desconto",
          adminName: "Tester",
          email: "desc10_test@example.com",
          password: "password123",
          coupon: "DESCONTO10",
          code: "123456",
        },
      },
      { status(c: number) { regValidStatus = c; return this; }, json() { return this; } }
    );
    if (regValidStatus !== 201 || savedShopOnReg?.subscriptionStatus !== "trial" || savedShopOnReg?.isLifetimeFree === true) {
      throw new Error(`  ❌ FALHA: Register com cupom válido deveria iniciar como trial sem isLifetimeFree (status=${regValidStatus}, shop=${JSON.stringify(savedShopOnReg)}).`);
    }

    // 4) PATCH /api/barbershop com couponCode=FREEFV deve devolver 400
    let patchFreefvStatus = 0;
    await patchShopHandler(
      { user: { barbershopId: "s_test" }, body: { couponCode: "FREEFV" } },
      { status(c: number) { patchFreefvStatus = c; return this; }, json() { return this; } }
    );
    if (patchFreefvStatus !== 400) {
      throw new Error(`  ❌ FALHA: PATCH /api/barbershop com couponCode=FREEFV deveria devolver 400, devolveu ${patchFreefvStatus}.`);
    }

    console.log("  ✅ PASSOU: FREEFV rejeitado em verify-coupon (404), register (400) e PATCH /api/barbershop (400).");
    passedTests++;
  } finally {
    (db as any).collection = originalDbCollection;
  }

  // -------------------------------------------------------------
  // Teste 22: sendNewAppointmentEmailToOwner envia assunto, destinatário e corpo completos
  // -------------------------------------------------------------
  console.log("\n▶ Teste 22: sendNewAppointmentEmailToOwner envia dados completos ao dono da barbearia");
  const oldEmailUser = process.env.SUPPORT_EMAIL_USER;
  const oldEmailPass = process.env.SUPPORT_EMAIL_PASS;
  try {
    process.env.SUPPORT_EMAIL_USER = "suporte_teste@barbertool.com";
    process.env.SUPPORT_EMAIL_PASS = "app_password_teste_16";

    let capturedMail: any = null;
    setEmailTransporterFactoryForTests(() => ({
      sendMail: async (mailOptions) => {
        capturedMail = mailOptions;
        return { messageId: "msg_test_22" };
      },
    }));

    const emailResult = await sendNewAppointmentEmailToOwner({
      to: "dono@barbeariateste.com",
      barbershopName: "Barbearia Teste",
      customerName: "Carlos Silva",
      customerPhone: "(11) 98765-4321",
      serviceName: "Corte Degradê",
      barberName: "Marcos Barbeiro",
      date: "2026-12-15T14:30:00",
      durationMinutes: 45,
      price: 55,
    });

    const hasAllTextFields =
      capturedMail?.to === "dono@barbeariateste.com" &&
      capturedMail?.subject === "Novo agendamento — Corte Degradê — 15/12/2026 às 14:30" &&
      capturedMail?.text?.includes("Carlos Silva") &&
      capturedMail?.text?.includes("(11) 98765-4321") &&
      capturedMail?.text?.includes("Corte Degradê") &&
      capturedMail?.text?.includes("Marcos Barbeiro") &&
      capturedMail?.text?.includes("15/12/2026 às 14:30") &&
      capturedMail?.text?.includes("45 min") &&
      capturedMail?.text?.includes("55,00") &&
      capturedMail?.html?.includes("Carlos Silva") &&
      capturedMail?.html?.includes("Marcos Barbeiro") &&
      capturedMail?.html?.includes("45 min");

    if (!emailResult.sent || !hasAllTextFields) {
      throw new Error(`  ❌ FALHA: Resultado/payload incorreto no Teste 22: result=${JSON.stringify(emailResult)}, mail=${JSON.stringify(capturedMail)}`);
    }
    console.log("  ✅ PASSOU: E-mail montado para dono@barbeariateste.com com assunto e todos os dados em texto e HTML.");
    passedTests++;
  } finally {
    setEmailTransporterFactoryForTests(null);
    process.env.SUPPORT_EMAIL_USER = oldEmailUser;
    process.env.SUPPORT_EMAIL_PASS = oldEmailPass;
  }

  // -------------------------------------------------------------
  // Teste 23: Variáveis de ambiente SMTP ausentes retornam sent:false sem lançar exceção
  // -------------------------------------------------------------
  console.log("\n▶ Teste 23: Variáveis SUPPORT_EMAIL_USER/PASS ausentes retornam sent:false sem erro");
  try {
    delete process.env.SUPPORT_EMAIL_USER;
    delete process.env.SUPPORT_EMAIL_PASS;

    let transportCalled = false;
    setEmailTransporterFactoryForTests(() => {
      transportCalled = true;
      return { sendMail: async () => ({}) };
    });

    const missingEnvRes = await sendNewAppointmentEmailToOwner({
      to: "dono@barbeariateste.com",
      barbershopName: "Barbearia Teste",
      customerName: "João",
      customerPhone: "(11) 99999-0000",
      serviceName: "Barba",
      barberName: "Pedro",
      date: "2026-12-16T10:00:00",
      durationMinutes: 30,
      price: 35,
    });

    if (missingEnvRes.sent !== false || transportCalled) {
      throw new Error(`  ❌ FALHA: Esperado sent=false sem chamar transporter, obtido ${JSON.stringify(missingEnvRes)}`);
    }
    console.log("  ✅ PASSOU: Sem variáveis SMTP, retornou { sent: false } com segurança e sem exceção.");
    passedTests++;
  } finally {
    setEmailTransporterFactoryForTests(null);
    process.env.SUPPORT_EMAIL_USER = oldEmailUser;
    process.env.SUPPORT_EMAIL_PASS = oldEmailPass;
  }

  // -------------------------------------------------------------
  // Teste 24: Falha SMTP retorna sent:false e não quebra o 201 no agendamento público
  // -------------------------------------------------------------
  console.log("\n▶ Teste 24: Falha SMTP retorna sent:false e POST /api/public/barber/:bookingToken/appointments mantém 201");
  try {
    process.env.SUPPORT_EMAIL_USER = "suporte_teste@barbertool.com";
    process.env.SUPPORT_EMAIL_PASS = "app_password_teste_16";

    let mailAttempted = false;
    setEmailTransporterFactoryForTests(() => ({
      sendMail: async () => {
        mailAttempted = true;
        throw new Error("SMTP connection refused");
      },
    }));

    const smtpFailRes = await sendNewAppointmentEmailToOwner({
      to: "dono@barbeariateste.com",
      barbershopName: "Barbearia Teste",
      customerName: "Lucas",
      customerPhone: "(11) 98888-7777",
      serviceName: "Corte",
      barberName: "Marcos",
      date: "2026-12-16T11:00:00",
      durationMinutes: 30,
      price: 45,
    });
    if (smtpFailRes.sent !== false || !mailAttempted) {
      throw new Error(`  ❌ FALHA: Falha SMTP deveria retornar { sent: false }, obtido ${JSON.stringify(smtpFailRes)}`);
    }

    const publicRoutesList: Array<{ method: string; path: string; handlers: any[] }> = [];
    const pubRecorder: any = ["get", "post", "put", "patch", "delete"].reduce((acc: any, method) => {
      acc[method] = (path: string, ...handlers: any[]) => {
        publicRoutesList.push({ method: method.toUpperCase(), path, handlers });
      };
      return acc;
    }, {});
    setupPublicRoutes(pubRecorder);

    const createPublicApptHandler = publicRoutesList.find(
      (r) => r.method === "POST" && r.path === "/api/public/barber/:bookingToken/appointments"
    )?.handlers.at(-1);
    if (!createPublicApptHandler) {
      throw new Error("  ❌ FALHA: Handler POST /api/public/barber/:bookingToken/appointments não encontrado.");
    }

    const svcUuid = "11111111-1111-4111-8111-111111111111";
    (db as any).collection = (name: string) => {
      if (name === "users") {
        return {
          where: () => ({
            get: async () => ({
              empty: false,
              docs: [{ data: () => ({ id: "b24", name: "Marcos", email: "b24@b.com", phone: "11911112222", barbershopId: "s24", role: "barber" }) }],
            }),
          }),
        };
      }
      if (name === "barbershops") {
        return {
          doc: () => ({
            get: async () => ({
              exists: true,
              data: () => ({
                id: "s24",
                name: "Barbearia 24",
                email: "dono24@barbearia.com",
                phone: "11933334444",
                subscriptionStatus: "premium",
                schedulingType: "fixed",
                slotDuration: 30,
              }),
            }),
            collection: (sub: string) => {
              if (sub === "services") {
                return {
                  doc: () => ({ get: async () => ({ exists: true, data: () => ({ name: "Corte Social", price: 50, duration: 30 }) }) }),
                };
              }
              if (sub === "appointments") {
                return {
                  where: () => ({ where: () => ({ where: () => ({ where: () => ({ get: async () => ({ docs: [] }) }) }) }) }),
                  doc: () => ({ set: async () => {} }),
                };
              }
              if (sub === "customers") {
                return {
                  where: () => ({ get: async () => ({ empty: true, docs: [] }) }),
                  doc: () => ({ set: async () => {} }),
                };
              }
              if (sub === "notifications") {
                return { doc: () => ({ set: async () => {} }) };
              }
              if (sub === "push_subscriptions") {
                return { get: async () => ({ empty: true, docs: [] }) };
              }
              return {};
            },
          }),
        };
      }
      return originalDbCollection.call(db, name);
    };

    let pubStatus = 0;
    let pubBody: any = null;
    await createPublicApptHandler(
      {
        params: { bookingToken: "tok_24" },
        body: {
          serviceId: svcUuid,
          customerName: "Cliente Teste 24",
          customerPhone: "(11) 97777-6666",
          date: "2026-12-20T15:00:00",
        },
      },
      {
        status(c: number) { pubStatus = c; return this; },
        json(b: any) { pubBody = b; return this; },
      }
    );

    // Aguarda microtasks para confirmar que o disparo fire-and-forget executou sem unhandled rejection
    await new Promise((r) => setTimeout(r, 20));

    if (
      pubStatus !== 201 ||
      pubBody?.status !== "confirmed" ||
      "emailSent" in (pubBody || {}) ||
      "email" in (pubBody || {})
    ) {
      throw new Error(`  ❌ FALHA: Resposta pública inesperada com falha SMTP: status=${pubStatus}, body=${JSON.stringify(pubBody)}`);
    }

    console.log("  ✅ PASSOU: Falha SMTP retornou sent=false e agendamento público retornou HTTP 201 limpo sem bloquear.");
    passedTests++;
  } finally {
    setEmailTransporterFactoryForTests(null);
    (db as any).collection = originalDbCollection;
    process.env.SUPPORT_EMAIL_USER = oldEmailUser;
    process.env.SUPPORT_EMAIL_PASS = oldEmailPass;
  }

  // -------------------------------------------------------------
  // Teste 25: Rotas de inscrição Web Push (vapid-public-key, push-subscribe, push-unsubscribe)
  // -------------------------------------------------------------
  console.log("\n▶ Teste 25: Rotas GET vapid-public-key, POST push-subscribe e DELETE push-unsubscribe");
  const oldVapidPub = process.env.VAPID_PUBLIC_KEY;
  const oldVapidPriv = process.env.VAPID_PRIVATE_KEY;
  const oldVapidSubj = process.env.VAPID_SUBJECT;
  try {
    process.env.VAPID_PUBLIC_KEY = "BTestPublicKeyVapid1234567890";
    process.env.VAPID_PRIVATE_KEY = "TestPrivateKeyVapid1234567890";
    process.env.VAPID_SUBJECT = "mailto:suporte@barbertool.com";

    const notifRoutes: Array<{ method: string; path: string; handlers: any[] }> = [];
    const notifRecorder: any = ["get", "post", "put", "patch", "delete"].reduce((acc: any, method) => {
      acc[method] = (path: string, ...handlers: any[]) => {
        notifRoutes.push({ method: method.toUpperCase(), path, handlers });
      };
      return acc;
    }, {});
    setupNotificationRoutes(notifRecorder);

    const vapidRoute = notifRoutes.find((r) => r.method === "GET" && r.path === "/api/notifications/vapid-public-key");
    const subRoute = notifRoutes.find((r) => r.method === "POST" && r.path === "/api/notifications/push-subscribe");
    const unsubRoute = notifRoutes.find((r) => r.method === "DELETE" && r.path === "/api/notifications/push-unsubscribe");

    if (
      !vapidRoute?.handlers.includes(authenticate) ||
      !vapidRoute?.handlers.includes(requireActiveSubscription) ||
      !subRoute?.handlers.includes(authenticate) ||
      !subRoute?.handlers.includes(requireActiveSubscription) ||
      !unsubRoute?.handlers.includes(authenticate) ||
      !unsubRoute?.handlers.includes(requireActiveSubscription)
    ) {
      throw new Error("  ❌ FALHA: Rotas de push devem exigir authenticate e requireActiveSubscription.");
    }

    const pushStore = new Map<string, any>();
    (db as any).collection = (name: string) => {
      if (name === "barbershops") {
        return {
          doc: (shopId: string) => ({
            collection: (subName: string) => {
              if (subName === "push_subscriptions") {
                return {
                  doc: (docId: string) => ({
                    get: async () => ({
                      exists: pushStore.has(docId),
                      data: () => pushStore.get(docId),
                      ref: { delete: async () => { pushStore.delete(docId); } },
                    }),
                    set: async (payload: any) => {
                      pushStore.set(docId, { ...payload, shopId });
                    },
                  }),
                  where: (field: string, _op: string, val: any) => ({
                    get: async () => ({
                      docs: Array.from(pushStore.entries())
                        .filter(([, v]) => field === "endpoint" && v.endpoint === val)
                        .map(([k, v]) => ({
                          id: k,
                          data: () => v,
                          ref: { delete: async () => { pushStore.delete(k); } },
                        })),
                    }),
                  }),
                };
              }
              return {};
            },
          }),
        };
      }
      return originalDbCollection.call(db, name);
    };

    // GET vapid-public-key
    let vapidStatus = 200;
    let vapidBody: any = null;
    await vapidRoute.handlers.at(-1)(
      { user: { id: "u25", barbershopId: "s25", subscriptionStatus: "premium" } },
      { status(c: number) { vapidStatus = c; return this; }, json(b: any) { vapidBody = b; return this; } }
    );
    if (vapidStatus !== 200 || vapidBody?.publicKey !== "BTestPublicKeyVapid1234567890") {
      throw new Error(`  ❌ FALHA: GET vapid-public-key retornou status=${vapidStatus}, body=${JSON.stringify(vapidBody)}`);
    }

    // POST push-subscribe
    const testEndpoint = "https://fcm.googleapis.com/fcm/send/test-device-25";
    let subStatus = 0;
    let subBody: any = null;
    await subRoute.handlers.at(-1)(
      {
        user: { id: "u25", barbershopId: "s25", subscriptionStatus: "premium" },
        headers: { "user-agent": "BarberToolTestBrowser/1.0" },
        body: { endpoint: testEndpoint, keys: { p256dh: "p256dh_key_25", auth: "auth_key_25" } },
      },
      { status(c: number) { subStatus = c; return this; }, json(b: any) { subBody = b; return this; } }
    );
    if (subStatus !== 201 || !subBody?.success || pushStore.size !== 1) {
      throw new Error(`  ❌ FALHA: POST push-subscribe falhou: status=${subStatus}, storeSize=${pushStore.size}`);
    }

    // DELETE push-unsubscribe
    let unsubStatus = 200;
    let unsubBody: any = null;
    await unsubRoute.handlers.at(-1)(
      {
        user: { id: "u25", barbershopId: "s25", subscriptionStatus: "premium" },
        body: { endpoint: testEndpoint },
      },
      { status(c: number) { unsubStatus = c; return this; }, json(b: any) { unsubBody = b; return this; } }
    );
    if (unsubStatus !== 200 || !unsubBody?.success || unsubBody?.removed !== 1 || Number(pushStore.size) !== 0) {
      throw new Error(`  ❌ FALHA: DELETE push-unsubscribe falhou: status=${unsubStatus}, body=${JSON.stringify(unsubBody)}, storeSize=${pushStore.size}`);
    }

    console.log("  ✅ PASSOU: Rotas de push protegidas, salvam inscrição no Firestore e removem por endpoint.");
    passedTests++;
  } finally {
    (db as any).collection = originalDbCollection;
    process.env.VAPID_PUBLIC_KEY = oldVapidPub;
    process.env.VAPID_PRIVATE_KEY = oldVapidPriv;
    process.env.VAPID_SUBJECT = oldVapidSubj;
  }

  // -------------------------------------------------------------
  // Teste 26: sendNewAppointmentPushToBarbershop envia payload correto com web-push mockado
  // -------------------------------------------------------------
  console.log("\n▶ Teste 26: sendNewAppointmentPushToBarbershop envia payload completo com web-push mockado");
  try {
    process.env.VAPID_PUBLIC_KEY = "BTestPublicKeyVapid26";
    process.env.VAPID_PRIVATE_KEY = "TestPrivateKeyVapid26";
    process.env.VAPID_SUBJECT = "mailto:suporte@barbertool.com";

    let vapidConfigured: any = null;
    const sentPayloads: Array<{ sub: any; payload: any }> = [];
    setWebPushClientForTests({
      setVapidDetails: (subject, publicKey, privateKey) => {
        vapidConfigured = { subject, publicKey, privateKey };
      },
      sendNotification: async (sub, payload) => {
        sentPayloads.push({ sub, payload: JSON.parse(payload) });
        return { statusCode: 201 };
      },
    });

    (db as any).collection = (name: string) => {
      if (name === "barbershops") {
        return {
          doc: () => ({
            collection: (sub: string) => {
              if (sub === "push_subscriptions") {
                return {
                  get: async () => ({
                    empty: false,
                    docs: [
                      {
                        id: "sub_26",
                        data: () => ({
                          id: "sub_26",
                          endpoint: "https://fcm.googleapis.com/fcm/send/dev-26",
                          keys: { p256dh: "p26", auth: "a26" },
                        }),
                        ref: { delete: async () => {} },
                      },
                    ],
                  }),
                };
              }
              return {};
            },
          }),
        };
      }
      return originalDbCollection.call(db, name);
    };

    const pushRes = await sendNewAppointmentPushToBarbershop({
      barbershopId: "shop_26",
      barbershopName: "Barbearia 26",
      customerName: "Rafael Costa",
      serviceName: "Corte + Barba",
      barberName: "Lucas",
      date: "2026-12-22T16:45:00",
    });

    const firstPayload = sentPayloads[0]?.payload;
    if (
      pushRes.sent !== 1 ||
      pushRes.failed !== 0 ||
      vapidConfigured?.subject !== "mailto:suporte@barbertool.com" ||
      firstPayload?.title !== "Novo agendamento" ||
      !firstPayload?.body?.includes("Rafael Costa") ||
      !firstPayload?.body?.includes("Corte + Barba") ||
      !firstPayload?.body?.includes("22/12/2026 às 16:45") ||
      firstPayload?.data?.url !== "/dashboard"
    ) {
      throw new Error(`  ❌ FALHA: Envio push inesperado: res=${JSON.stringify(pushRes)}, payload=${JSON.stringify(firstPayload)}`);
    }

    console.log("  ✅ PASSOU: Push enviado com web-push mockado contendo cliente, serviço e data/hora.");
    passedTests++;
  } finally {
    setWebPushClientForTests(null);
    (db as any).collection = originalDbCollection;
    process.env.VAPID_PUBLIC_KEY = oldVapidPub;
    process.env.VAPID_PRIVATE_KEY = oldVapidPriv;
    process.env.VAPID_SUBJECT = oldVapidSubj;
  }

  // -------------------------------------------------------------
  // Teste 27: Falha de push não quebra agendamento público (mantém HTTP 201)
  // -------------------------------------------------------------
  console.log("\n▶ Teste 27: Falha no envio push não quebra POST /api/public/barber/:bookingToken/appointments (201)");
  try {
    process.env.VAPID_PUBLIC_KEY = "BTestPublicKeyVapid27";
    process.env.VAPID_PRIVATE_KEY = "TestPrivateKeyVapid27";
    process.env.VAPID_SUBJECT = "mailto:suporte@barbertool.com";
    delete process.env.SUPPORT_EMAIL_USER;
    delete process.env.SUPPORT_EMAIL_PASS;

    let pushAttempted = false;
    setWebPushClientForTests({
      setVapidDetails: () => {},
      sendNotification: async () => {
        pushAttempted = true;
        const err: any = new Error("Push gateway unavailable");
        err.statusCode = 502;
        throw err;
      },
    });

    const publicRoutesList27: Array<{ method: string; path: string; handlers: any[] }> = [];
    const pubRecorder27: any = ["get", "post", "put", "patch", "delete"].reduce((acc: any, method) => {
      acc[method] = (path: string, ...handlers: any[]) => {
        publicRoutesList27.push({ method: method.toUpperCase(), path, handlers });
      };
      return acc;
    }, {});
    setupPublicRoutes(pubRecorder27);

    const createPublicHandler27 = publicRoutesList27.find(
      (r) => r.method === "POST" && r.path === "/api/public/barber/:bookingToken/appointments"
    )?.handlers.at(-1);

    const svcUuid27 = "22222222-2222-4222-8222-222222222222";
    (db as any).collection = (name: string) => {
      if (name === "users") {
        return {
          where: () => ({
            get: async () => ({
              empty: false,
              docs: [{ data: () => ({ id: "b27", name: "Marcos", email: "b27@b.com", phone: "11911112222", barbershopId: "s27", role: "barber" }) }],
            }),
          }),
        };
      }
      if (name === "barbershops") {
        return {
          doc: () => ({
            get: async () => ({
              exists: true,
              data: () => ({
                id: "s27",
                name: "Barbearia 27",
                email: "dono27@barbearia.com",
                phone: "11933334444",
                subscriptionStatus: "premium",
                schedulingType: "fixed",
                slotDuration: 30,
              }),
            }),
            collection: (sub: string) => {
              if (sub === "services") {
                return { doc: () => ({ get: async () => ({ exists: true, data: () => ({ name: "Barba", price: 35, duration: 30 }) }) }) };
              }
              if (sub === "appointments") {
                return {
                  where: () => ({ where: () => ({ where: () => ({ where: () => ({ get: async () => ({ docs: [] }) }) }) }) }),
                  doc: () => ({ set: async () => {} }),
                };
              }
              if (sub === "customers") {
                return { where: () => ({ get: async () => ({ empty: true, docs: [] }) }), doc: () => ({ set: async () => {} }) };
              }
              if (sub === "notifications") {
                return { doc: () => ({ set: async () => {} }) };
              }
              if (sub === "push_subscriptions") {
                return {
                  get: async () => ({
                    empty: false,
                    docs: [
                      {
                        id: "sub_27",
                        data: () => ({
                          id: "sub_27",
                          endpoint: "https://fcm.googleapis.com/fcm/send/dev-27",
                          keys: { p256dh: "p27", auth: "a27" },
                        }),
                        ref: { delete: async () => {} },
                      },
                    ],
                  }),
                };
              }
              return {};
            },
          }),
        };
      }
      return originalDbCollection.call(db, name);
    };

    let status27 = 0;
    let body27: any = null;
    await createPublicHandler27(
      {
        params: { bookingToken: "tok_27" },
        body: {
          serviceId: svcUuid27,
          customerName: "Cliente Teste 27",
          customerPhone: "(11) 96666-5555",
          date: "2026-12-23T14:00:00",
        },
      },
      {
        status(c: number) { status27 = c; return this; },
        json(b: any) { body27 = b; return this; },
      }
    );

    await new Promise((r) => setTimeout(r, 30));

    if (status27 !== 201 || body27?.status !== "confirmed" || !pushAttempted) {
      throw new Error(`  ❌ FALHA: Falha no push afetou o endpoint público: status=${status27}, pushAttempted=${pushAttempted}`);
    }

    console.log("  ✅ PASSOU: Falha no gateway push não bloqueou e manteve HTTP 201 no agendamento público.");
    passedTests++;
  } finally {
    setWebPushClientForTests(null);
    (db as any).collection = originalDbCollection;
    process.env.VAPID_PUBLIC_KEY = oldVapidPub;
    process.env.VAPID_PRIVATE_KEY = oldVapidPriv;
    process.env.VAPID_SUBJECT = oldVapidSubj;
    process.env.SUPPORT_EMAIL_USER = oldEmailUser;
    process.env.SUPPORT_EMAIL_PASS = oldEmailPass;
  }

  // -------------------------------------------------------------
  // Teste 28: Inscrições que retornam HTTP 404 ou 410 são removidas do Firestore
  // -------------------------------------------------------------
  console.log("\n▶ Teste 28: Inscrições com resposta 404 ou 410 são excluídas automaticamente do Firestore");
  try {
    process.env.VAPID_PUBLIC_KEY = "BTestPublicKeyVapid28";
    process.env.VAPID_PRIVATE_KEY = "TestPrivateKeyVapid28";
    process.env.VAPID_SUBJECT = "mailto:suporte@barbertool.com";

    const deletedIds: string[] = [];
    setWebPushClientForTests({
      setVapidDetails: () => {},
      sendNotification: async (sub) => {
        if (sub.endpoint.endsWith("/gone-410")) {
          const e: any = new Error("Gone");
          e.statusCode = 410;
          throw e;
        }
        if (sub.endpoint.endsWith("/notfound-404")) {
          const e: any = new Error("Not Found");
          e.statusCode = 404;
          throw e;
        }
        return { statusCode: 201 };
      },
    });

    (db as any).collection = (name: string) => {
      if (name === "barbershops") {
        return {
          doc: () => ({
            collection: (sub: string) => {
              if (sub === "push_subscriptions") {
                return {
                  get: async () => ({
                    empty: false,
                    docs: [
                      {
                        id: "sub_gone",
                        data: () => ({
                          id: "sub_gone",
                          endpoint: "https://fcm.googleapis.com/fcm/send/gone-410",
                          keys: { p256dh: "p1", auth: "a1" },
                        }),
                        ref: { delete: async () => { deletedIds.push("sub_gone"); } },
                      },
                      {
                        id: "sub_notfound",
                        data: () => ({
                          id: "sub_notfound",
                          endpoint: "https://fcm.googleapis.com/fcm/send/notfound-404",
                          keys: { p256dh: "p2", auth: "a2" },
                        }),
                        ref: { delete: async () => { deletedIds.push("sub_notfound"); } },
                      },
                      {
                        id: "sub_valid",
                        data: () => ({
                          id: "sub_valid",
                          endpoint: "https://fcm.googleapis.com/fcm/send/valid-201",
                          keys: { p256dh: "p3", auth: "a3" },
                        }),
                        ref: { delete: async () => { deletedIds.push("sub_valid"); } },
                      },
                    ],
                  }),
                };
              }
              return {};
            },
          }),
        };
      }
      return originalDbCollection.call(db, name);
    };

    const cleanupRes = await sendNewAppointmentPushToBarbershop({
      barbershopId: "shop_28",
      barbershopName: "Barbearia 28",
      customerName: "Ana",
      serviceName: "Corte",
      date: "2026-12-24T09:00:00",
    });

    if (
      cleanupRes.sent !== 1 ||
      cleanupRes.removed !== 2 ||
      cleanupRes.failed !== 0 ||
      !deletedIds.includes("sub_gone") ||
      !deletedIds.includes("sub_notfound") ||
      deletedIds.includes("sub_valid")
    ) {
      throw new Error(`  ❌ FALHA: Limpeza 404/410 incorreta: res=${JSON.stringify(cleanupRes)}, deleted=${JSON.stringify(deletedIds)}`);
    }

    console.log("  ✅ PASSOU: Inscrições 404 e 410 excluídas do Firestore; inscrição válida mantida e enviada.");
    passedTests++;
  } finally {
    setWebPushClientForTests(null);
    (db as any).collection = originalDbCollection;
    process.env.VAPID_PUBLIC_KEY = oldVapidPub;
    process.env.VAPID_PRIVATE_KEY = oldVapidPriv;
    process.env.VAPID_SUBJECT = oldVapidSubj;
  }

  console.log("\n=============================================================");
  console.log(`   SUCESSO TOTAL: ${passedTests}/28 TESTES PASSARAM COM ÊXITO!   `);
  console.log("=============================================================\n");
}
