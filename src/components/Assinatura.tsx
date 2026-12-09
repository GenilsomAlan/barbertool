import React, { useState, useEffect } from "react";
import {
  Check,
  ShieldAlert,
  CreditCard,
  Lock,
  Clock,
  ExternalLink,
  HelpCircle,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Calendar,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { motion } from "motion/react";
import { api } from "../services/api";
import { formatPhone } from "../utils/phone";

interface AssinaturaProps {
  barbershop: any;
  onUpdate?: (updatedData?: any) => void;
}

interface PlanInfo {
  name: string;
  description: string;
  value: number;
  currency: string;
  cycle: string;
  billingType: string;
  trialDays: number;
}

interface SubscriptionInfo {
  status: string;
  isTrialActive: boolean;
  trialEndsAt: string | null;
  trialDaysRemaining: number;
  planValue: number;
  cycle: string;
  billingType: string;
  hasPaymentMethod: boolean;
  nextDueDate: string | null;
  creditCardBrand: string | null;
  creditCardLast4: string | null;
  asaasSubscriptionId: string | null;
  asaasCustomerId: string | null;
  asaasLiveStatus: string | null;
  lastPaymentStatus: string | null;
}

interface SubscriptionSuccessState {
  status: string;
  nextDueDate: string;
  trialDaysRemaining: number;
  isTrialActive: boolean;
  message: string;
  creditCard?: {
    brand: string;
    last4: string;
  };
}

function formatCardNumber(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 19);
  return digits.replace(/(\d{4})(?=\d)/g, "$1 ").trim();
}

function formatExpiry(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

function formatCpfCnpj(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 14);
  if (digits.length <= 11) {
    return digits
      .replace(/(\d{3})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  }
  return digits
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d)/, "$1-$2");
}

function formatCep(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

function formatCurrencyBRL(val?: number) {
  const numeric = typeof val === "number" && !Number.isNaN(val) ? val : 49.9;
  return numeric.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function formatDate(dateStr?: string | null) {
  if (!dateStr) return "-";
  try {
    const normalized = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? `${dateStr}T12:00:00` : dateStr;
    const date = new Date(normalized);
    if (Number.isNaN(date.getTime())) return dateStr;
    return date.toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return dateStr;
  }
}

export default function Assinatura({ barbershop, onUpdate }: AssinaturaProps) {
  const [planInfo, setPlanInfo] = useState<PlanInfo | null>(null);
  const [subscriptionInfo, setSubscriptionInfo] = useState<SubscriptionInfo | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(true);

  // Estados de envio, erro e sucesso
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [errorState, setErrorState] = useState<{
    title: string;
    detail?: string;
    details?: string[];
  } | null>(null);
  const [successState, setSuccessState] = useState<SubscriptionSuccessState | null>(null);

  // Campos do cartão (nunca persistidos em localStorage ou Firestore)
  const [cardNumber, setCardNumber] = useState("");
  const [cardHolderName, setCardHolderName] = useState("");
  const [cardExpiry, setCardExpiry] = useState("");
  const [cardCcv, setCardCcv] = useState("");

  // Dados do titular exigidos pela rota
  const [holderName, setHolderName] = useState(barbershop?.name || "");
  const [holderEmail, setHolderEmail] = useState(barbershop?.email || "");
  const [holderCpfCnpj, setHolderCpfCnpj] = useState("");
  const [holderPostalCode, setHolderPostalCode] = useState("");
  const [holderAddress, setHolderAddress] = useState(barbershop?.address || "");
  const [holderAddressNumber, setHolderAddressNumber] = useState("");
  const [holderPhone, setHolderPhone] = useState(barbershop?.phone ? formatPhone(barbershop.phone) : "");

  useEffect(() => {
    if (barbershop) {
      setHolderName((prev) => prev || barbershop.name || "");
      setHolderEmail((prev) => prev || barbershop.email || "");
      setHolderAddress((prev) => prev || barbershop.address || "");
      setHolderPhone((prev) => prev || (barbershop.phone ? formatPhone(barbershop.phone) : ""));
    }
  }, [barbershop]);

  const loadBillingData = async () => {
    try {
      const [planRes, subRes] = await Promise.all([
        api.payments.getPlan().catch(() => null),
        api.payments.getSubscription().catch(() => null),
      ]);

      if (planRes?.plan) {
        setPlanInfo(planRes.plan);
      }
      if (subRes?.success) {
        setSubscriptionInfo(subRes);
      }
    } finally {
      setLoadingInfo(false);
    }
  };

  useEffect(() => {
    loadBillingData();
  }, []);

  const primaryColor = barbershop?.primaryColor || "#171717";
  const secondaryColor = barbershop?.secondaryColor || "#ffffff";

  // Mantém cálculo de dias restantes do trial a partir de trialEndsAt
  const getTrialDaysRemaining = () => {
    const trialEndsAt = subscriptionInfo?.trialEndsAt || barbershop?.trialEndsAt;
    if (!trialEndsAt) return subscriptionInfo?.trialDaysRemaining ?? 0;
    const now = new Date();
    const end = new Date(trialEndsAt);
    const diffTime = end.getTime() - now.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays > 0 ? diffDays : 0;
  };

  const trialDaysRemaining = getTrialDaysRemaining();
  const subscriptionStatus = subscriptionInfo?.status || barbershop?.subscriptionStatus || "trial";
  const isTrialActuallyActive =
    subscriptionStatus === "trial" &&
    (!(subscriptionInfo?.trialEndsAt || barbershop?.trialEndsAt) || trialDaysRemaining > 0);

  const effectivePlanValue = planInfo?.value ?? subscriptionInfo?.planValue ?? 49.9;
  const effectiveTrialDays = planInfo?.trialDays ?? 14;
  const effectivePlanName = planInfo?.name || "Plano Premium Mensal";

  const hasLinkedActiveSubscription =
    Boolean(subscriptionInfo?.hasPaymentMethod) &&
    Boolean(subscriptionInfo?.asaasSubscriptionId) &&
    (subscriptionStatus === "premium" || isTrialActuallyActive);

  const handleSubscribeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorState(null);
    setSuccessState(null);

    const cleanCardNumber = cardNumber.replace(/\D/g, "");
    const cleanExpiry = cardExpiry.replace(/\D/g, "");
    const cleanCcv = cardCcv.replace(/\D/g, "");
    const cleanCpfCnpj = holderCpfCnpj.replace(/\D/g, "");
    const cleanPostalCode = holderPostalCode.replace(/\D/g, "");
    const cleanPhone = holderPhone.replace(/\D/g, "");

    if (cleanCardNumber.length < 13 || cleanCardNumber.length > 19) {
      setErrorState({
        title: "Falha na autorização do cartão de crédito no Asaas.",
        detail: "Informe um número de cartão de crédito válido.",
      });
      return;
    }

    if (!cardHolderName.trim()) {
      setErrorState({
        title: "Falha na autorização do cartão de crédito no Asaas.",
        detail: "Informe o nome do titular impresso no cartão.",
      });
      return;
    }

    if (cleanExpiry.length !== 4) {
      setErrorState({
        title: "Falha na autorização do cartão de crédito no Asaas.",
        detail: "Informe a validade do cartão no formato MM/AA.",
      });
      return;
    }

    const expiryMonth = cleanExpiry.slice(0, 2);
    const expiryYearShort = cleanExpiry.slice(2, 4);
    const monthNum = parseInt(expiryMonth, 10);
    if (monthNum < 1 || monthNum > 12) {
      setErrorState({
        title: "Falha na autorização do cartão de crédito no Asaas.",
        detail: "Mês de validade do cartão inválido (01 a 12).",
      });
      return;
    }
    const expiryYear = `20${expiryYearShort}`;

    if (cleanCcv.length < 3 || cleanCcv.length > 4) {
      setErrorState({
        title: "Falha na autorização do cartão de crédito no Asaas.",
        detail: "Informe um código de segurança (CVV) válido com 3 ou 4 dígitos.",
      });
      return;
    }

    if (
      !holderName.trim() ||
      !holderEmail.trim() ||
      (cleanCpfCnpj.length !== 11 && cleanCpfCnpj.length !== 14) ||
      cleanPostalCode.length !== 8 ||
      !holderAddress.trim() ||
      !holderAddressNumber.trim() ||
      cleanPhone.length < 10
    ) {
      setErrorState({
        title: "Falha na autorização do cartão de crédito no Asaas.",
        detail: "Preencha corretamente todos os dados do titular (nome, e-mail, CPF/CNPJ, CEP, endereço, número e telefone).",
      });
      return;
    }

    setSubmitting(true);

    try {
      // 1. Criar ou recuperar cliente no Asaas com os dados do titular
      await api.payments.ensureAsaasCustomer({
        name: holderName.trim(),
        email: holderEmail.trim(),
        cpfCnpj: cleanCpfCnpj,
        postalCode: cleanPostalCode,
        address: holderAddress.trim(),
        addressNumber: holderAddressNumber.trim(),
        phone: cleanPhone,
      });

      // 2. Criar assinatura recorrente mensal com cartão de crédito
      const subscriptionResult = await api.payments.createSubscription({
        billingType: "CREDIT_CARD",
        creditCard: {
          holderName: cardHolderName.trim().toUpperCase(),
          number: cleanCardNumber,
          expiryMonth,
          expiryYear,
          ccv: cleanCcv,
        },
        creditCardHolderInfo: {
          name: holderName.trim(),
          email: holderEmail.trim(),
          cpfCnpj: cleanCpfCnpj,
          postalCode: cleanPostalCode,
          addressNumber: holderAddressNumber.trim(),
          phone: cleanPhone,
        },
      });

      // Limpar dados sensíveis do cartão da memória após envio
      setCardNumber("");
      setCardHolderName("");
      setCardExpiry("");
      setCardCcv("");

      // 3. Atualizar os dados via GET /api/payments/subscription e notificar o dashboard
      const freshSub = await api.payments.getSubscription().catch(() => null);
      if (freshSub?.success) {
        setSubscriptionInfo(freshSub);
      }
      if (onUpdate) {
        onUpdate();
      }

      setSuccessState({
        status: freshSub?.status || subscriptionResult.status,
        nextDueDate: freshSub?.nextDueDate || subscriptionResult.nextDueDate,
        trialDaysRemaining: freshSub?.trialDaysRemaining ?? subscriptionResult.trialDaysRemaining ?? 0,
        isTrialActive: freshSub?.isTrialActive ?? subscriptionResult.isTrialActive ?? false,
        message: subscriptionResult.message || "Assinatura criada com sucesso!",
        creditCard: subscriptionResult.creditCard,
      });
    } catch (err: any) {
      const backendMsg = err?.message && err.message !== "Something went wrong" ? err.message : undefined;
      const backendDetails = Array.isArray(err?.details)
        ? err.details.map((d: any) => d?.description || d?.code).filter(Boolean)
        : undefined;

      setErrorState({
        title: "Falha na autorização do cartão de crédito no Asaas.",
        detail: backendMsg,
        details: backendDetails,
      });

      // Atualiza estado da assinatura caso tenha mudado para payment_failed
      const freshSub = await api.payments.getSubscription().catch(() => null);
      if (freshSub?.success) {
        setSubscriptionInfo(freshSub);
      }
      if (onUpdate) {
        onUpdate();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelSubscription = async () => {
    setCancelling(true);
    setErrorState(null);
    try {
      await api.payments.cancel();
      setConfirmCancel(false);
      setSuccessState(null);
      const freshSub = await api.payments.getSubscription().catch(() => null);
      if (freshSub?.success) {
        setSubscriptionInfo(freshSub);
      }
      if (onUpdate) {
        onUpdate();
      }
    } catch (err: any) {
      setErrorState({
        title: "Não foi possível cancelar a assinatura.",
        detail: err?.message,
      });
    } finally {
      setCancelling(false);
    }
  };

  const statusLabel = (status: string) => {
    switch (status) {
      case "premium":
      case "active":
        return "Plano Premium (Ativo)";
      case "trial":
        return isTrialActuallyActive ? "Teste Gratuito (Ativo)" : "Período de Testes Expirado";
      case "free_restricted":
        return "Bloqueada / Trial Expirado";
      case "payment_failed":
        return "Falha na Autorização do Cartão";
      case "past_due":
        return "Pagamento em Atraso";
      case "cancelled":
        return "Assinatura Cancelada";
      default:
        return status;
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      className="space-y-6"
    >
      {/* Overview & Plan Card */}
      <div className="bg-white p-8 rounded-3xl border border-neutral-100 shadow-sm space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="font-bold text-lg text-neutral-900">Gerenciamento da Assinatura</h3>
            <p className="text-neutral-400 text-sm">
              Gerencie seu plano mensal recorrente, acompanhe o período de testes e cadastre seu cartão de crédito.
            </p>
          </div>
          <div className="px-4 py-2.5 rounded-2xl bg-neutral-900 text-white shrink-0 flex items-center gap-3">
            <CreditCard size={18} className="text-yellow-400" />
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">{effectivePlanName}</p>
              <p className="text-sm font-black">
                {formatCurrencyBRL(effectivePlanValue)}/mês • {effectiveTrialDays} dias de trial
              </p>
            </div>
          </div>
        </div>

        {/* Dynamic Alerts based on status */}
        {(subscriptionStatus === "free_restricted" || (subscriptionStatus === "trial" && !isTrialActuallyActive)) && (
          <div className="p-5 bg-red-50 border border-red-100 rounded-2xl flex items-start gap-4">
            <div className="p-3 bg-red-100 text-red-600 rounded-xl mt-1 shrink-0">
              <Lock size={20} />
            </div>
            <div className="space-y-1">
              <h4 className="font-bold text-red-950 text-sm">Período de Testes Expirado — Assinatura Necessária</h4>
              <p className="text-xs text-red-700 leading-relaxed">
                Seu período de avaliação gratuita terminou. Para liberar novamente o acesso aos módulos do sistema e ao link público de agendamentos, conclua sua assinatura mensal com cartão de crédito abaixo.
              </p>
            </div>
          </div>
        )}

        {(subscriptionStatus === "payment_failed" || subscriptionStatus === "past_due") && (
          <div className="p-5 bg-red-50 border border-red-100 rounded-2xl flex items-start gap-4">
            <div className="p-3 bg-red-100 text-red-600 rounded-xl mt-1 shrink-0">
              <ShieldAlert size={20} />
            </div>
            <div className="space-y-1">
              <h4 className="font-bold text-red-950 text-sm">Pendência no Pagamento com Cartão</h4>
              <p className="text-xs text-red-700 leading-relaxed">
                Não foi possível autorizar a cobrança no cartão informado anteriormente. Atualize os dados do cartão de crédito abaixo para reativar seu acesso.
              </p>
            </div>
          </div>
        )}

        {subscriptionStatus === "cancelled" && (
          <div className="p-5 bg-amber-50 border border-amber-100 rounded-2xl flex items-start gap-4">
            <div className="p-3 bg-amber-100 text-amber-700 rounded-xl mt-1 shrink-0">
              <XCircle size={20} />
            </div>
            <div className="space-y-1">
              <h4 className="font-bold text-amber-950 text-sm">Assinatura Cancelada</h4>
              <p className="text-xs text-amber-800 leading-relaxed">
                Sua assinatura foi cancelada. Para reativar o plano Premium mensal, cadastre um cartão de crédito no formulário abaixo.
              </p>
            </div>
          </div>
        )}

        {isTrialActuallyActive && (
          <div className="p-5 bg-blue-50/70 border border-blue-100 rounded-2xl flex items-start gap-4">
            <div className="p-3 bg-blue-100 text-blue-600 rounded-xl mt-1 shrink-0">
              <Clock size={20} />
            </div>
            <div className="space-y-1">
              <h4 className="font-bold text-blue-950 text-sm">Conta Regular em Período de Testes</h4>
              <p className="text-xs text-blue-700 leading-relaxed">
                Você possui <span className="font-bold">{trialDaysRemaining} dias</span> restantes de avaliação gratuita completa.{" "}
                {hasLinkedActiveSubscription
                  ? `Seu cartão já está validado e a primeira cobrança mensal ocorrerá somente em ${formatDate(subscriptionInfo?.nextDueDate)}.`
                  : "Você pode cadastrar seu cartão agora sem ser cobrado antes do término do trial."}
              </p>
            </div>
          </div>
        )}

        {subscriptionStatus === "premium" && (
          <div className="p-5 bg-emerald-50/70 border border-emerald-100 rounded-2xl flex items-start gap-4">
            <div className="p-3 bg-emerald-100 text-emerald-600 rounded-xl mt-1 shrink-0">
              <Check size={20} />
            </div>
            <div className="space-y-1">
              <h4 className="font-bold text-emerald-950 text-sm">Tudo Ok! Conta Premium Ativa</h4>
              <p className="text-xs text-emerald-700 leading-relaxed">
                Sua assinatura Premium mensal está ativa e em dia. Todos os seus recursos de link público, múltiplos barbeiros, estatísticas e relatórios estão 100% liberados.
              </p>
            </div>
          </div>
        )}

        {/* Detailed Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
          {/* Situation card */}
          <div className="p-6 rounded-2xl border border-neutral-100 bg-neutral-50/50 space-y-4">
            <h4 className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Situação da Conta</h4>

            <div className="flex items-center gap-3">
              <div className="relative flex">
                <span
                  className={`absolute inline-flex h-3 w-3 rounded-full opacity-75 animate-ping ${
                    subscriptionStatus === "premium"
                      ? "bg-emerald-400"
                      : isTrialActuallyActive
                      ? "bg-blue-400"
                      : "bg-red-400"
                  }`}
                />
                <span
                  className={`relative inline-flex rounded-full h-3 w-3 ${
                    subscriptionStatus === "premium"
                      ? "bg-emerald-500"
                      : isTrialActuallyActive
                      ? "bg-blue-500"
                      : "bg-red-500"
                  }`}
                />
              </div>
              <span className="text-sm font-bold text-neutral-800">{statusLabel(subscriptionStatus)}</span>
            </div>

            <div className="space-y-2 pt-2 text-xs text-neutral-600">
              <div className="flex justify-between border-b border-neutral-100 pb-2">
                <span>Plano:</span>
                <span className="font-semibold text-neutral-900">{effectivePlanName}</span>
              </div>
              <div className="flex justify-between border-b border-neutral-100 pb-2">
                <span>Forma de Cobrança:</span>
                <span className="font-semibold text-neutral-900">Cartão de Crédito (Mensal)</span>
              </div>
              <div className="flex justify-between border-b border-neutral-100 pb-2">
                <span>
                  {hasLinkedActiveSubscription ? "Próxima Cobrança:" : "Fim do Período de Teste:"}
                </span>
                <span className="font-semibold text-neutral-900">
                  {hasLinkedActiveSubscription
                    ? formatDate(subscriptionInfo?.nextDueDate)
                    : formatDate(subscriptionInfo?.trialEndsAt || barbershop?.trialEndsAt)}
                </span>
              </div>
              <div className="flex justify-between pb-1">
                <span>Valor de Cobrança:</span>
                <span className="font-semibold text-neutral-900">{formatCurrencyBRL(effectivePlanValue)} / mês</span>
              </div>
            </div>
          </div>

          {/* Payment method / Pending items card */}
          <div className="p-6 rounded-2xl border border-neutral-100 bg-neutral-50/50 space-y-4">
            <h4 className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Método de Pagamento e Status</h4>

            {loadingInfo ? (
              <div className="flex items-center gap-2 text-xs text-neutral-400 py-4">
                <Loader2 size={16} className="animate-spin" />
                Consultando dados da assinatura...
              </div>
            ) : hasLinkedActiveSubscription ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-emerald-600">
                  <Check size={18} className="border border-emerald-200 rounded-full p-0.5 bg-emerald-50" />
                  <span className="text-xs font-bold">Cartão de crédito cadastrado e validado</span>
                </div>
                <div className="p-3 bg-white rounded-xl border border-neutral-100 text-xs space-y-1">
                  <p className="font-bold text-neutral-900">
                    {subscriptionInfo?.creditCardBrand || "CARTÃO"} •••• {subscriptionInfo?.creditCardLast4 || "****"}
                  </p>
                  <p className="text-neutral-500">
                    Próxima cobrança: <strong className="text-neutral-800">{formatDate(subscriptionInfo?.nextDueDate)}</strong>
                  </p>
                  {isTrialActuallyActive && (
                    <p className="text-blue-600 font-medium">
                      {trialDaysRemaining} dias restantes de trial antes da primeira cobrança
                    </p>
                  )}
                </div>

                {!confirmCancel ? (
                  <button
                    type="button"
                    onClick={() => setConfirmCancel(true)}
                    className="text-xs font-bold text-red-600 hover:text-red-700 underline"
                  >
                    Cancelar assinatura recorrente
                  </button>
                ) : (
                  <div className="p-3 bg-red-50 border border-red-100 rounded-xl space-y-2">
                    <p className="text-[11px] font-semibold text-red-800">
                      Confirma o cancelamento da renovação mensal no Asaas?
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={cancelling}
                        onClick={handleCancelSubscription}
                        className="px-3 py-1.5 bg-red-600 text-white text-[11px] font-bold rounded-lg hover:bg-red-700 disabled:opacity-50"
                      >
                        {cancelling ? "Cancelando..." : "Sim, cancelar"}
                      </button>
                      <button
                        type="button"
                        disabled={cancelling}
                        onClick={() => setConfirmCancel(false)}
                        className="px-3 py-1.5 bg-white border border-neutral-200 text-neutral-700 text-[11px] font-bold rounded-lg"
                      >
                        Voltar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : subscriptionStatus === "free_restricted" ||
              subscriptionStatus === "payment_failed" ||
              subscriptionStatus === "past_due" ||
              (subscriptionStatus === "trial" && !isTrialActuallyActive) ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-red-600">
                  <ShieldAlert size={18} />
                  <span className="text-xs font-bold">Assinatura aguardando cartão de crédito</span>
                </div>
                <p className="text-[11px] text-neutral-500">
                  Preencha os dados do cartão de crédito abaixo para ativar imediatamente sua licença mensal e liberar todos os recursos.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-blue-600">
                  <Clock size={18} />
                  <span className="text-xs font-bold">Nenhuma pendência durante o trial</span>
                </div>
                <p className="text-[11px] text-neutral-500">
                  Restam <strong>{trialDaysRemaining} dias</strong> de teste grátis. Cadastre seu cartão abaixo para garantir continuidade automática ao fim do trial (sem cobrança antecipada).
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Success Feedback Banner */}
        {successState && (
          <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-start gap-4">
            <CheckCircle2 size={22} className="text-emerald-600 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs text-emerald-900">
              <p className="font-bold text-sm">Assinatura confirmada com sucesso!</p>
              <p>{successState.message}</p>
              <div className="flex flex-wrap gap-4 pt-1 font-medium">
                <span>
                  Status: <strong className="uppercase">{successState.status}</strong>
                </span>
                <span className="flex items-center gap-1">
                  <Calendar size={13} />
                  Próxima cobrança: <strong>{formatDate(successState.nextDueDate)}</strong>
                </span>
                <span>
                  Dias restantes de trial: <strong>{successState.trialDaysRemaining}</strong>
                </span>
                {successState.creditCard?.last4 && (
                  <span>
                    Cartão: <strong>{successState.creditCard.brand} •••• {successState.creditCard.last4}</strong>
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Error Feedback Banner */}
        {errorState && (
          <div className="p-5 bg-red-50 border border-red-200 rounded-2xl flex items-start gap-4">
            <AlertCircle size={22} className="text-red-600 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs text-red-800">
              <p className="font-bold text-sm text-red-950">{errorState.title}</p>
              {errorState.detail && <p className="leading-relaxed">{errorState.detail}</p>}
              {errorState.details && errorState.details.length > 0 && (
                <ul className="list-disc pl-4 space-y-0.5 pt-1">
                  {errorState.details.map((msg, idx) => (
                    <li key={idx}>{msg}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {/* Credit Card Checkout Form (when not yet linked & active, or when user wants to pay/reactivate) */}
        {!hasLinkedActiveSubscription && (
          <form onSubmit={handleSubscribeSubmit} className="pt-4 border-t border-neutral-100 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-neutral-900 flex items-center gap-2">
                  <CreditCard size={18} className="text-neutral-700" />
                  Assinar {effectivePlanName} ({formatCurrencyBRL(effectivePlanValue)}/mês)
                </h4>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Cobrança mensal recorrente exclusivamente via cartão de crédito.{" "}
                  {isTrialActuallyActive
                    ? `Você não será cobrado antes do término dos seus ${trialDaysRemaining} dias de trial.`
                    : "A primeira cobrança será processada imediatamente após autorização."}
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-xl border border-emerald-100 shrink-0">
                <ShieldCheck size={14} />
                Ambiente Seguro (HTTPS)
              </div>
            </div>

            {/* Dados do Cartão */}
            <div className="p-6 rounded-2xl bg-neutral-50 border border-neutral-100 space-y-4">
              <h5 className="text-xs font-bold text-neutral-500 uppercase tracking-wider">Dados do Cartão de Crédito</h5>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-600">Número do Cartão *</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="cc-number"
                    placeholder="0000 0000 0000 0000"
                    value={cardNumber}
                    onChange={(e) => setCardNumber(formatCardNumber(e.target.value))}
                    required
                    className="w-full px-4 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-600">Nome Impresso no Cartão *</label>
                  <input
                    type="text"
                    autoComplete="cc-name"
                    placeholder="Ex: JOAO DA SILVA"
                    value={cardHolderName}
                    onChange={(e) => setCardHolderName(e.target.value)}
                    required
                    className="w-full px-4 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm uppercase outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-600">Validade (MM/AA) *</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="cc-exp"
                    placeholder="MM/AA"
                    maxLength={5}
                    value={cardExpiry}
                    onChange={(e) => setCardExpiry(formatExpiry(e.target.value))}
                    required
                    className="w-full px-4 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-600">CVV *</label>
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="cc-csc"
                    placeholder="123"
                    maxLength={4}
                    value={cardCcv}
                    onChange={(e) => setCardCcv(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    required
                    className="w-full px-4 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </div>
              </div>
            </div>

            {/* Dados do Titular */}
            <div className="p-6 rounded-2xl bg-neutral-50 border border-neutral-100 space-y-4">
              <h5 className="text-xs font-bold text-neutral-500 uppercase tracking-wider">Dados do Titular e Faturamento</h5>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-600">Nome Completo *</label>
                  <input
                    type="text"
                    placeholder="Nome completo do titular"
                    value={holderName}
                    onChange={(e) => setHolderName(e.target.value)}
                    required
                    className="w-full px-4 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-600">E-mail *</label>
                  <input
                    type="email"
                    placeholder="titular@barbearia.com"
                    value={holderEmail}
                    onChange={(e) => setHolderEmail(e.target.value)}
                    required
                    className="w-full px-4 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-600">CPF ou CNPJ *</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="000.000.000-00"
                    value={holderCpfCnpj}
                    onChange={(e) => setHolderCpfCnpj(formatCpfCnpj(e.target.value))}
                    required
                    className="w-full px-4 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-600">Telefone / WhatsApp *</label>
                  <input
                    type="tel"
                    placeholder="(00) 00000-0000"
                    value={holderPhone}
                    onChange={(e) => setHolderPhone(formatPhone(e.target.value))}
                    required
                    className="w-full px-4 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-600">CEP *</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="00000-000"
                    value={holderPostalCode}
                    onChange={(e) => setHolderPostalCode(formatCep(e.target.value))}
                    required
                    className="w-full px-4 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2 space-y-1.5">
                    <label className="text-xs font-bold text-neutral-600">Endereço *</label>
                    <input
                      type="text"
                      placeholder="Rua, Avenida..."
                      value={holderAddress}
                      onChange={(e) => setHolderAddress(e.target.value)}
                      required
                      className="w-full px-4 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-neutral-900"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-600">Número *</label>
                    <input
                      type="text"
                      placeholder="123"
                      value={holderAddressNumber}
                      onChange={(e) => setHolderAddressNumber(e.target.value)}
                      required
                      className="w-full px-4 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-neutral-900"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
              <p className="text-[11px] text-neutral-400 leading-relaxed">
                Os dados do cartão são enviados diretamente com segurança ao provedor de pagamentos e nunca são salvos no navegador ou banco local.
              </p>
              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto flex items-center justify-center gap-2 px-8 py-3.5 rounded-2xl font-bold hover:scale-[1.02] active:scale-[0.98] transition-all text-sm shadow-xl disabled:opacity-50 shrink-0"
                style={{
                  backgroundColor: primaryColor,
                  color: secondaryColor,
                  boxShadow: `0 10px 15px -3px ${primaryColor}33`,
                }}
              >
                {submitting ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    Processando Assinatura...
                  </>
                ) : (
                  <>
                    <CreditCard size={16} />
                    {isTrialActuallyActive ? "Validar Cartão e Garantir Plano" : "Assinar Plano Premium"}
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Benefits checklist & Support */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white p-8 rounded-3xl border border-neutral-100 shadow-sm space-y-4">
          <h4 className="text-sm font-bold text-neutral-800 flex items-center gap-2">
            <CreditCard size={18} className="text-neutral-500" />
            Recursos inclusos na licença Premium
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-neutral-600">
            <div className="flex items-start gap-2">
              <Check size={16} className="text-emerald-500 shrink-0 mt-0.5" />
              <span>Link de agendamento online público personalizado</span>
            </div>
            <div className="flex items-start gap-2">
              <Check size={16} className="text-emerald-500 shrink-0 mt-0.5" />
              <span>Integração de WhatsApp para contatos da barbearia</span>
            </div>
            <div className="flex items-start gap-2">
              <Check size={16} className="text-emerald-500 shrink-0 mt-0.5" />
              <span>Criação ilimitada de usuários (membros da equipe)</span>
            </div>
            <div className="flex items-start gap-2">
              <Check size={16} className="text-emerald-500 shrink-0 mt-0.5" />
              <span>Personalização visual com logo e cores proprietárias</span>
            </div>
            <div className="flex items-start gap-2">
              <Check size={16} className="text-emerald-500 shrink-0 mt-0.5" />
              <span>Intervalos e durações de agendamento dinâmico</span>
            </div>
            <div className="flex items-start gap-2">
              <Check size={16} className="text-emerald-500 shrink-0 mt-0.5" />
              <span>Painel de Estatísticas e Gerenciamento de Faturamento</span>
            </div>
          </div>
        </div>

        <div className="bg-white p-8 rounded-3xl border border-neutral-100 shadow-sm flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <h4 className="text-sm font-bold text-neutral-800 flex items-center gap-2">
              <HelpCircle size={18} className="text-neutral-500" />
              Precisa de ajuda?
            </h4>
            <p className="text-xs text-neutral-500 leading-relaxed">
              Dúvidas sobre pagamentos, estornos, notas fiscais ou alteração de dados de cobrança? Fale direto conosco.
            </p>
          </div>
          <a
            href="https://wa.me/5534997410717"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 w-full py-2.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-bold rounded-xl text-xs transition-colors border border-neutral-200"
          >
            Falar pelo WhatsApp
            <ExternalLink size={12} />
          </a>
        </div>
      </div>
    </motion.div>
  );
}
