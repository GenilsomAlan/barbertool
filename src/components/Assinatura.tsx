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
  RefreshCw,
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

  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [isEditingCard, setIsEditingCard] = useState(false);

  const [errorState, setErrorState] = useState<{
    title: string;
    detail?: string;
    details?: string[];
  } | null>(null);
  const [successState, setSuccessState] = useState<SubscriptionSuccessState | null>(null);

  // Campos do cartão (mantidos apenas em memória durante o envio; nunca salvos em localStorage ou Firestore)
  const [cardNumber, setCardNumber] = useState("");
  const [cardHolderName, setCardHolderName] = useState("");
  const [cardExpiry, setCardExpiry] = useState("");
  const [cardCcv, setCardCcv] = useState("");

  // Dados do titular exigidos pelo provedor de pagamentos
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
  const isLifetimeFree = barbershop?.appliedCoupon?.toUpperCase() === "FREEFV";

  const isTrialActuallyActive =
    subscriptionStatus === "trial" &&
    (!(subscriptionInfo?.trialEndsAt || barbershop?.trialEndsAt) || trialDaysRemaining > 0);

  const isActivePaid = subscriptionStatus === "premium" || subscriptionStatus === "active";
  const isExpiredOrRestricted =
    subscriptionStatus === "free_restricted" ||
    (subscriptionStatus === "trial" && !isTrialActuallyActive);
  const isPaymentIssue = subscriptionStatus === "payment_failed" || subscriptionStatus === "past_due";
  const isCancelled = subscriptionStatus === "cancelled";

  const effectivePlanValue = planInfo?.value ?? subscriptionInfo?.planValue ?? 49.9;
  const effectiveTrialDays = planInfo?.trialDays ?? 14;
  const effectivePlanName = planInfo?.name || "Plano Premium Mensal";

  const hasLinkedActiveSubscription =
    Boolean(subscriptionInfo?.hasPaymentMethod) &&
    Boolean(subscriptionInfo?.asaasSubscriptionId) &&
    (isActivePaid || isTrialActuallyActive);

  const nextDueDateRaw = subscriptionInfo?.nextDueDate || barbershop?.nextDueDate || null;
  const trialEndsAtRaw = subscriptionInfo?.trialEndsAt || barbershop?.trialEndsAt || null;

  const clearCardInputs = () => {
    setCardNumber("");
    setCardHolderName("");
    setCardExpiry("");
    setCardCcv("");
  };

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
        detail:
          "Preencha corretamente todos os dados do titular (nome, e-mail, CPF/CNPJ, CEP, endereço, número e telefone).",
      });
      return;
    }

    setSubmitting(true);

    const creditCardPayload = {
      holderName: cardHolderName.trim().toUpperCase(),
      number: cleanCardNumber,
      expiryMonth,
      expiryYear,
      ccv: cleanCcv,
    };

    const holderPayload = {
      name: holderName.trim(),
      email: holderEmail.trim(),
      cpfCnpj: cleanCpfCnpj,
      postalCode: cleanPostalCode,
      addressNumber: holderAddressNumber.trim(),
      phone: cleanPhone,
    };

    try {
      let actionResult: any;

      if (isEditingCard && hasLinkedActiveSubscription) {
        // Atualização de cartão em assinatura existente (PUT /api/payments/subscription/credit-card)
        actionResult = await api.payments.updateCreditCard({
          creditCard: creditCardPayload,
          creditCardHolderInfo: holderPayload,
        });
      } else {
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
        actionResult = await api.payments.createSubscription({
          billingType: "CREDIT_CARD",
          creditCard: creditCardPayload,
          creditCardHolderInfo: holderPayload,
        });
      }

      clearCardInputs();
      setIsEditingCard(false);

      const freshSub = await api.payments.getSubscription().catch(() => null);
      if (freshSub?.success) {
        setSubscriptionInfo(freshSub);
      }
      if (onUpdate) {
        onUpdate();
      }

      setSuccessState({
        status: freshSub?.status || actionResult.status,
        nextDueDate: freshSub?.nextDueDate || actionResult.nextDueDate,
        trialDaysRemaining: freshSub?.trialDaysRemaining ?? actionResult.trialDaysRemaining ?? 0,
        isTrialActive: freshSub?.isTrialActive ?? actionResult.isTrialActive ?? false,
        message: actionResult.message || "Assinatura confirmada com sucesso!",
        creditCard: actionResult.creditCard,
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
      setIsEditingCard(false);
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

  const getStatusMeta = () => {
    if (isLifetimeFree) {
      return {
        label: "Acesso Premium Vitalício (Cupom FREEFV)",
        tone: "emerald" as const,
        icon: <ShieldCheck size={16} className="text-emerald-600 shrink-0" />,
      };
    }
    if (isActivePaid) {
      return {
        label: "Assinatura Premium Ativa",
        tone: "emerald" as const,
        icon: <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />,
      };
    }
    if (isTrialActuallyActive) {
      return {
        label: "Período de Testes Ativo",
        tone: "blue" as const,
        icon: <Clock size={16} className="text-blue-600 shrink-0" />,
      };
    }
    if (isPaymentIssue) {
      return {
        label: subscriptionStatus === "past_due" ? "Pagamento em Atraso" : "Falha na Autorização do Cartão",
        tone: "red" as const,
        icon: <ShieldAlert size={16} className="text-red-600 shrink-0" />,
      };
    }
    if (isCancelled) {
      return {
        label: "Assinatura Cancelada",
        tone: "amber" as const,
        icon: <XCircle size={16} className="text-amber-600 shrink-0" />,
      };
    }
    return {
      label: "Período de Testes Expirado",
      tone: "red" as const,
      icon: <Lock size={16} className="text-red-600 shrink-0" />,
    };
  };

  const statusMeta = getStatusMeta();
  const shouldShowForm = !isLifetimeFree && (!hasLinkedActiveSubscription || isEditingCard);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.18 }}
      className="space-y-6"
    >
      {/* Bloco Principal: Visão Geral do Plano e Faturamento */}
      <div className="bg-white rounded-2xl border border-neutral-200/90 overflow-hidden">
        {/* Cabeçalho */}
        <div className="p-6 sm:p-8 border-b border-neutral-100 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-medium text-neutral-500">
              <span>{effectivePlanName}</span>
              <span aria-hidden="true">·</span>
              <span>Cobrança mensal</span>
              <span aria-hidden="true">·</span>
              <span>Cartão de crédito</span>
            </div>
            <h3 className="text-xl font-bold text-neutral-900 tracking-tight">
              Assinatura e Faturamento
            </h3>
            <p className="text-sm text-neutral-500 max-w-2xl">
              Acompanhe a situação da sua licença, confira a próxima data de cobrança e gerencie seu cartão de crédito.
            </p>
          </div>

          <div className="flex items-baseline gap-2 lg:text-right shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-neutral-100">
            <div>
              <div className="text-2xl font-bold text-neutral-900 tabular-nums tracking-tight">
                {formatCurrencyBRL(effectivePlanValue)}
                <span className="text-sm font-medium text-neutral-500"> / mês</span>
              </div>
              <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">
                {effectiveTrialDays} dias de teste gratuito na adesão
              </p>
            </div>
          </div>
        </div>

        {/* Faixa de Estado da Conta (diferenciada por estado, com ícone + texto explícito) */}
        <div className="px-6 sm:px-8 pt-6">
          {isLifetimeFree && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200/80 flex items-start gap-3.5">
              <ShieldCheck size={20} className="text-emerald-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h4 className="text-sm font-semibold text-emerald-950">
                  Acesso Premium Liberado via Cupom
                </h4>
                <p className="text-xs text-emerald-800 leading-relaxed">
                  Sua barbearia possui acesso completo ativo por meio do cupom promocional aplicado, sem necessidade de cobrança mensal no cartão.
                </p>
              </div>
            </div>
          )}

          {!isLifetimeFree && isExpiredOrRestricted && (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200/80 flex items-start gap-3.5">
              <Lock size={20} className="text-red-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h4 className="text-sm font-semibold text-red-950">
                  Período de Testes Expirado — Assinatura Necessária
                </h4>
                <p className="text-xs text-red-800 leading-relaxed">
                  Seu período gratuito terminou. Cadastre um cartão de crédito abaixo para ativar a assinatura mensal de {formatCurrencyBRL(effectivePlanValue)} e liberar novamente todos os módulos e o link público de agendamento.
                </p>
              </div>
            </div>
          )}

          {!isLifetimeFree && isPaymentIssue && (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200/80 flex items-start gap-3.5">
              <ShieldAlert size={20} className="text-red-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h4 className="text-sm font-semibold text-red-950">
                  {subscriptionStatus === "past_due"
                    ? "Pagamento em Atraso — Regularização Necessária"
                    : "Falha na Autorização do Cartão"}
                </h4>
                <p className="text-xs text-red-800 leading-relaxed">
                  Não foi possível concluir a cobrança no cartão informado. Informe um cartão de crédito válido abaixo para reativar imediatamente o acesso à plataforma.
                </p>
              </div>
            </div>
          )}

          {!isLifetimeFree && isCancelled && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200/80 flex items-start gap-3.5">
              <XCircle size={20} className="text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h4 className="text-sm font-semibold text-amber-950">
                  Assinatura Cancelada
                </h4>
                <p className="text-xs text-amber-900 leading-relaxed">
                  A renovação mensal foi interrompida e os módulos operacionais estão bloqueados. Para reativar sua conta, informe um cartão de crédito no formulário abaixo.
                </p>
              </div>
            </div>
          )}

          {!isLifetimeFree && isTrialActuallyActive && (
            <div className="p-4 rounded-xl bg-blue-50/80 border border-blue-200/80 flex items-start gap-3.5">
              <Clock size={20} className="text-blue-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h4 className="text-sm font-semibold text-blue-950">
                  Período de Testes Ativo ({trialDaysRemaining}{" "}
                  {trialDaysRemaining === 1 ? "dia restante" : "dias restantes"})
                </h4>
                <p className="text-xs text-blue-800 leading-relaxed">
                  {hasLinkedActiveSubscription
                    ? `Seu cartão já está validado. Nenhuma cobrança será feita antes do término do teste — o primeiro débito está agendado para ${formatDate(nextDueDateRaw)}.`
                    : `Você está utilizando o sistema gratuitamente até ${formatDate(trialEndsAtRaw)}. Você pode cadastrar seu cartão abaixo agora sem ser cobrado antes do fim do período de testes.`}
                </p>
              </div>
            </div>
          )}

          {!isLifetimeFree && isActivePaid && (
            <div className="p-4 rounded-xl bg-emerald-50/80 border border-emerald-200/80 flex items-start gap-3.5">
              <CheckCircle2 size={20} className="text-emerald-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h4 className="text-sm font-semibold text-emerald-950">
                  Assinatura Premium em Dia
                </h4>
                <p className="text-xs text-emerald-800 leading-relaxed">
                  Sua assinatura mensal está ativa e todos os recursos da barbearia estão liberados. Próxima renovação agendada para{" "}
                  <span className="font-semibold tabular-nums">{formatDate(nextDueDateRaw)}</span>.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Grade Estruturada em 2 Colunas (divisória sutil, sem cards aninhados com sombra) */}
        <div className="p-6 sm:p-8 grid grid-cols-1 md:grid-cols-2 gap-8 divide-y md:divide-y-0 md:divide-x divide-neutral-100">
          {/* Coluna 1: Detalhes do Plano e Ciclo */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-neutral-500 tracking-wide uppercase">
                Detalhes da Assinatura
              </h4>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-900">
                {statusMeta.icon}
                <span>{statusMeta.label}</span>
              </div>
            </div>

            <dl className="divide-y divide-neutral-100 text-sm">
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-neutral-500">Plano atual</dt>
                <dd className="font-semibold text-neutral-900 text-right">{effectivePlanName}</dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-neutral-500">Valor mensal</dt>
                <dd className="font-semibold text-neutral-900 tabular-nums text-right">
                  {formatCurrencyBRL(effectivePlanValue)} / mês
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-neutral-500">Forma de pagamento</dt>
                <dd className="font-semibold text-neutral-900 text-right">Cartão de crédito</dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-neutral-500">
                  {hasLinkedActiveSubscription ? "Próxima cobrança" : "Fim do período de testes"}
                </dt>
                <dd className="font-semibold text-neutral-900 tabular-nums text-right">
                  {isLifetimeFree
                    ? "Isento (Cupom)"
                    : hasLinkedActiveSubscription
                    ? formatDate(nextDueDateRaw)
                    : formatDate(trialEndsAtRaw)}
                </dd>
              </div>
            </dl>
          </div>

          {/* Coluna 2: Método de Pagamento e Ações */}
          <div className="pt-6 md:pt-0 md:pl-8 flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              <h4 className="text-xs font-semibold text-neutral-500 tracking-wide uppercase">
                Método de Pagamento
              </h4>

              {loadingInfo ? (
                <div className="flex items-center gap-2.5 text-sm text-neutral-500 py-4">
                  <Loader2 size={16} className="animate-spin text-neutral-400" />
                  <span>Consultando dados da assinatura...</span>
                </div>
              ) : isLifetimeFree ? (
                <p className="text-sm text-neutral-600 leading-relaxed">
                  Nenhum método de pagamento necessário enquanto o cupom promocional estiver ativo.
                </p>
              ) : hasLinkedActiveSubscription ? (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200/80 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-lg bg-white border border-neutral-200 flex items-center justify-center shrink-0">
                        <CreditCard size={18} className="text-neutral-700" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-neutral-900 tabular-nums truncate">
                          {subscriptionInfo?.creditCardBrand || "CARTÃO"}{" "}
                          •••• {subscriptionInfo?.creditCardLast4 || "****"}
                        </p>
                        <p className="text-xs text-neutral-500 tabular-nums mt-0.5">
                          Próxima cobrança em{" "}
                          <span className="font-medium text-neutral-800">
                            {formatDate(nextDueDateRaw)}
                          </span>
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-emerald-700 whitespace-nowrap shrink-0">
                      Vinculado
                    </span>
                  </div>

                  {isTrialActuallyActive && (
                    <p className="text-xs text-blue-700 font-medium tabular-nums">
                      Restam {trialDaysRemaining}{" "}
                      {trialDaysRemaining === 1 ? "dia" : "dias"} de avaliação gratuita antes do primeiro débito.
                    </p>
                  )}

                  {/* Ações para assinatura ativa: Trocar cartão / Cancelar */}
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setErrorState(null);
                        setSuccessState(null);
                        setConfirmCancel(false);
                        setIsEditingCard((prev) => !prev);
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl border border-neutral-200 bg-white text-neutral-800 hover:bg-neutral-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      <RefreshCw size={14} />
                      {isEditingCard ? "Fechar alteração de cartão" : "Trocar cartão"}
                    </button>

                    {!confirmCancel && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditingCard(false);
                          setConfirmCancel(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl border border-red-200 bg-white text-red-700 hover:bg-red-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        Cancelar assinatura
                      </button>
                    )}
                  </div>

                  {confirmCancel && (
                    <div className="p-4 bg-red-50 border border-red-200 rounded-xl space-y-3">
                      <p className="text-xs font-medium text-red-900 leading-relaxed">
                        Ao confirmar o cancelamento, a cobrança recorrente no Asaas será encerrada e o acesso operacional da barbearia será bloqueado.
                      </p>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          disabled={cancelling}
                          onClick={handleCancelSubscription}
                          className="px-4 py-2 bg-red-600 text-white text-xs font-semibold rounded-lg hover:bg-red-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                        >
                          {cancelling ? "Cancelando..." : "Confirmar cancelamento"}
                        </button>
                        <button
                          type="button"
                          disabled={cancelling}
                          onClick={() => setConfirmCancel(false)}
                          className="px-4 py-2 bg-white border border-neutral-200 text-neutral-700 text-xs font-semibold rounded-lg hover:bg-neutral-50 transition-colors whitespace-nowrap shrink-0"
                        >
                          Manter assinatura
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200/80 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-neutral-800">
                    <CreditCard size={16} className="text-neutral-500 shrink-0" />
                    <span>
                      {isTrialActuallyActive
                        ? "Nenhum cartão cadastrado ainda"
                        : "Cartão necessário para ativação"}
                    </span>
                  </div>
                  <p className="text-xs text-neutral-500 leading-relaxed">
                    {isTrialActuallyActive
                      ? `Você ainda tem ${trialDaysRemaining} ${
                          trialDaysRemaining === 1 ? "dia" : "dias"
                        } de teste gratuito. Preencha o cartão abaixo para garantir continuidade automática ao fim do período de testes.`
                      : "Informe um cartão de crédito válido no formulário abaixo para iniciar sua assinatura mensal e liberar o acesso."}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Feedback de Sucesso */}
        {successState && (
          <div className="px-6 sm:px-8 pb-6">
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-3.5">
              <CheckCircle2 size={20} className="text-emerald-700 shrink-0 mt-0.5" />
              <div className="space-y-1.5 text-xs text-emerald-950">
                <p className="font-semibold text-sm">{successState.message}</p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-emerald-800 tabular-nums">
                  <span>
                    Status: <strong className="uppercase">{successState.status}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Calendar size={13} />
                    Próxima cobrança: <strong>{formatDate(successState.nextDueDate)}</strong>
                  </span>
                  <span>
                    Dias restantes de teste: <strong>{successState.trialDaysRemaining}</strong>
                  </span>
                  {successState.creditCard?.last4 && (
                    <span>
                      Cartão: <strong>{successState.creditCard.brand} •••• {successState.creditCard.last4}</strong>
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Feedback de Erro (preserva título padrão e detalhes do 402/400) */}
        {errorState && (
          <div className="px-6 sm:px-8 pb-6">
            <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3.5">
              <AlertCircle size={20} className="text-red-700 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs text-red-900">
                <p className="font-semibold text-sm text-red-950">{errorState.title}</p>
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
          </div>
        )}

        {/* Formulário de Cartão de Crédito (Assinar, Reativar ou Trocar Cartão) */}
        {shouldShowForm && (
          <form
            onSubmit={handleSubscribeSubmit}
            className="p-6 sm:p-8 border-t border-neutral-100 bg-neutral-50/40 space-y-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <h4 className="text-base font-bold text-neutral-900 flex items-center gap-2">
                  <CreditCard size={18} className="text-neutral-700" />
                  {isEditingCard
                    ? "Atualizar Cartão de Crédito"
                    : isCancelled || isPaymentIssue
                    ? `Reativar ${effectivePlanName} (${formatCurrencyBRL(effectivePlanValue)}/mês)`
                    : `Assinar ${effectivePlanName} (${formatCurrencyBRL(effectivePlanValue)}/mês)`}
                </h4>
                <p className="text-xs text-neutral-500 leading-relaxed">
                  {isEditingCard
                    ? "O novo cartão será utilizado automaticamente nas próximas cobranças mensais, sem gerar cobrança duplicada."
                    : isTrialActuallyActive
                    ? `Cobrança mensal exclusiva em cartão de crédito. Você não será cobrado antes do término dos seus ${trialDaysRemaining} dias de teste.`
                    : "Cobrança mensal recorrente exclusivamente via cartão de crédito. A primeira cobrança será processada após autorização."}
                </p>
              </div>
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap shrink-0">
                <ShieldCheck size={15} />
                <span>Ambiente seguro (HTTPS)</span>
              </div>
            </div>

            {/* Seção 1: Dados do Cartão */}
            <div className="space-y-4">
              <h5 className="text-xs font-semibold text-neutral-500 uppercase tracking-wide">
                Dados do Cartão
              </h5>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-neutral-700">
                    Número do Cartão *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="cc-number"
                    placeholder="0000 0000 0000 0000"
                    value={cardNumber}
                    onChange={(e) => setCardNumber(formatCardNumber(e.target.value))}
                    required
                    className="w-full px-3.5 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm tabular-nums outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-neutral-700">
                    Nome Impresso no Cartão *
                  </label>
                  <input
                    type="text"
                    autoComplete="cc-name"
                    placeholder="Ex: JOAO DA SILVA"
                    value={cardHolderName}
                    onChange={(e) => setCardHolderName(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm uppercase outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-neutral-700">
                    Validade (MM/AA) *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="cc-exp"
                    placeholder="MM/AA"
                    maxLength={5}
                    value={cardExpiry}
                    onChange={(e) => setCardExpiry(formatExpiry(e.target.value))}
                    required
                    className="w-full px-3.5 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm tabular-nums outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-neutral-700">
                    CVV *
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="cc-csc"
                    placeholder="123"
                    maxLength={4}
                    value={cardCcv}
                    onChange={(e) => setCardCcv(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    required
                    className="w-full px-3.5 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm tabular-nums outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </div>
              </div>
            </div>

            {/* Seção 2: Dados do Titular */}
            <div className="pt-4 border-t border-neutral-200/70 space-y-4">
              <h5 className="text-xs font-semibold text-neutral-500 uppercase tracking-wide">
                Dados do Titular e Faturamento
              </h5>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-neutral-700">
                    Nome Completo *
                  </label>
                  <input
                    type="text"
                    placeholder="Nome completo do titular"
                    value={holderName}
                    onChange={(e) => setHolderName(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-neutral-700">
                    E-mail *
                  </label>
                  <input
                    type="email"
                    placeholder="titular@barbearia.com"
                    value={holderEmail}
                    onChange={(e) => setHolderEmail(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-neutral-700">
                    CPF ou CNPJ *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="000.000.000-00"
                    value={holderCpfCnpj}
                    onChange={(e) => setHolderCpfCnpj(formatCpfCnpj(e.target.value))}
                    required
                    className="w-full px-3.5 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm tabular-nums outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-neutral-700">
                    Telefone / WhatsApp *
                  </label>
                  <input
                    type="tel"
                    placeholder="(00) 00000-0000"
                    value={holderPhone}
                    onChange={(e) => setHolderPhone(formatPhone(e.target.value))}
                    required
                    className="w-full px-3.5 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm tabular-nums outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-neutral-700">
                    CEP *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="00000-000"
                    value={holderPostalCode}
                    onChange={(e) => setHolderPostalCode(formatCep(e.target.value))}
                    required
                    className="w-full px-3.5 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm tabular-nums outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2 space-y-1.5">
                    <label className="block text-xs font-semibold text-neutral-700">
                      Endereço *
                    </label>
                    <input
                      type="text"
                      placeholder="Rua, Avenida..."
                      value={holderAddress}
                      onChange={(e) => setHolderAddress(e.target.value)}
                      required
                      className="w-full px-3.5 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-neutral-900"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-neutral-700">
                      Número *
                    </label>
                    <input
                      type="text"
                      placeholder="123"
                      value={holderAddressNumber}
                      onChange={(e) => setHolderAddressNumber(e.target.value)}
                      required
                      className="w-full px-3.5 py-2.5 bg-white border border-neutral-200 rounded-xl text-sm tabular-nums outline-none focus:ring-2 focus:ring-neutral-900"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <p className="text-xs text-neutral-500 leading-relaxed max-w-lg">
                Os dados do cartão são transmitidos diretamente via HTTPS ao provedor de pagamentos e nunca ficam salvos no navegador ou no banco de dados.
              </p>
              <div className="flex items-center gap-3 shrink-0">
                {isEditingCard && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setIsEditingCard(false);
                      clearCardInputs();
                      setErrorState(null);
                    }}
                    className="px-4 py-3 rounded-xl border border-neutral-200 bg-white text-neutral-700 text-xs font-semibold hover:bg-neutral-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    Cancelar edição
                  </button>
                )}
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-semibold text-sm transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                  style={{
                    backgroundColor: primaryColor,
                    color: secondaryColor,
                  }}
                >
                  {submitting ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      <span>Processando...</span>
                    </>
                  ) : (
                    <>
                      <CreditCard size={16} />
                      <span>
                        {isEditingCard
                          ? "Salvar novo cartão"
                          : isTrialActuallyActive
                          ? "Validar cartão e garantir plano"
                          : isCancelled || isPaymentIssue
                          ? "Reativar assinatura"
                          : "Assinar Plano Premium"}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Recursos Inclusos e Suporte */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white p-6 sm:p-8 rounded-2xl border border-neutral-200/90 space-y-4">
          <h4 className="text-sm font-bold text-neutral-900">
            Recursos inclusos na licença Premium
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-xs text-neutral-600">
            <div className="flex items-start gap-2.5">
              <Check size={15} className="text-emerald-600 shrink-0 mt-0.5" />
              <span>Link de agendamento online público personalizado</span>
            </div>
            <div className="flex items-start gap-2.5">
              <Check size={15} className="text-emerald-600 shrink-0 mt-0.5" />
              <span>Integração de WhatsApp para contatos da barbearia</span>
            </div>
            <div className="flex items-start gap-2.5">
              <Check size={15} className="text-emerald-600 shrink-0 mt-0.5" />
              <span>Criação ilimitada de usuários (membros da equipe)</span>
            </div>
            <div className="flex items-start gap-2.5">
              <Check size={15} className="text-emerald-600 shrink-0 mt-0.5" />
              <span>Personalização visual com logotipo e cores da marca</span>
            </div>
            <div className="flex items-start gap-2.5">
              <Check size={15} className="text-emerald-600 shrink-0 mt-0.5" />
              <span>Intervalos e durações de agendamento dinâmicos</span>
            </div>
            <div className="flex items-start gap-2.5">
              <Check size={15} className="text-emerald-600 shrink-0 mt-0.5" />
              <span>Painel de estatísticas e exportação de relatórios</span>
            </div>
          </div>
        </div>

        <div className="bg-white p-6 sm:p-8 rounded-2xl border border-neutral-200/90 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <h4 className="text-sm font-bold text-neutral-900 flex items-center gap-2">
              <HelpCircle size={16} className="text-neutral-500" />
              <span>Precisa de ajuda?</span>
            </h4>
            <p className="text-xs text-neutral-500 leading-relaxed">
              Dúvidas sobre cobranças, troca de cartão ou gerenciamento da assinatura? Fale diretamente com nossa equipe.
            </p>
          </div>
          <a
            href="https://wa.me/5534997410717"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 w-full py-2.5 px-4 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 font-semibold rounded-xl text-xs transition-colors border border-neutral-200 whitespace-nowrap"
          >
            <span>Falar pelo WhatsApp</span>
            <ExternalLink size={13} />
          </a>
        </div>
      </div>
    </motion.div>
  );
}
