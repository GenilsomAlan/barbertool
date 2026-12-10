import nodemailer from "nodemailer";

export interface MailTransporter {
  sendMail: (mailOptions: {
    from: string;
    to: string;
    subject: string;
    text: string;
    html: string;
  }) => Promise<any>;
}

export type EmailTransporterFactory = (credentials: {
  user: string;
  pass: string;
}) => MailTransporter;

const defaultTransporterFactory: EmailTransporterFactory = ({ user, pass }) =>
  nodemailer.createTransport({
    service: "gmail",
    auth: {
      user,
      pass,
    },
  });

let customTransporterFactory: EmailTransporterFactory | null = null;

/**
 * Permite substituir o transporter apenas em testes automatizados.
 */
export function setEmailTransporterFactoryForTests(factory: EmailTransporterFactory | null) {
  customTransporterFactory = factory;
}

export interface NewAppointmentOwnerEmailInput {
  to?: string | null;
  barbershopName?: string | null;
  customerName: string;
  customerPhone: string;
  serviceName: string;
  barberName: string;
  date: string;
  durationMinutes: number;
  price: number;
}

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatAppointmentDatePtBr(dateStr: string): string {
  const clean = String(dateStr || "").trim();
  const isoLocalMatch = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(clean);
  if (isoLocalMatch) {
    const [, year, month, day, hour, minute] = isoLocalMatch;
    return `${day}/${month}/${year} às ${hour}:${minute}`;
  }

  const parsed = new Date(clean);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  return clean;
}

function formatCurrencyBrl(value: number): string {
  const numeric = Number(value);
  const safeValue = Number.isFinite(numeric) ? numeric : 0;
  return safeValue.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

/**
 * Envia notificação por e-mail ao dono da barbearia sobre um novo agendamento público.
 * Nunca lança exceção e nunca retorna dados sensíveis.
 */
export async function sendNewAppointmentEmailToOwner(
  input: NewAppointmentOwnerEmailInput
): Promise<{ sent: boolean }> {
  try {
    const emailUser = (process.env.SUPPORT_EMAIL_USER || "").trim();
    const emailPass = (process.env.SUPPORT_EMAIL_PASS || "").trim();

    if (!emailUser || !emailPass) {
      console.warn(
        "[EmailService] SUPPORT_EMAIL_USER ou SUPPORT_EMAIL_PASS não configurados. Notificação de novo agendamento ao dono ignorada."
      );
      return { sent: false };
    }

    const recipient = (input.to || "").trim();
    if (!recipient) {
      console.warn(
        "[EmailService] E-mail do dono da barbearia ausente. Notificação de novo agendamento ignorada."
      );
      return { sent: false };
    }

    const barbershopName = (input.barbershopName || "Sua Barbearia").trim();
    const customerName = (input.customerName || "Cliente").trim();
    const customerPhone = (input.customerPhone || "Não informado").trim();
    const serviceName = (input.serviceName || "Serviço").trim();
    const barberName = (input.barberName || "Profissional").trim();
    const formattedDateTime = formatAppointmentDatePtBr(input.date);
    const durationMinutes = Number(input.durationMinutes) || 30;
    const formattedPrice = formatCurrencyBrl(input.price);

    const subject = `Novo agendamento — ${serviceName} — ${formattedDateTime}`;

    const text = [
      `Olá! Você recebeu um novo agendamento online na ${barbershopName}.`,
      "",
      `Cliente: ${customerName}`,
      `Telefone / WhatsApp: ${customerPhone}`,
      `Serviço: ${serviceName}`,
      `Profissional: ${barberName}`,
      `Data e hora: ${formattedDateTime}`,
      `Duração: ${durationMinutes} min`,
      `Valor: ${formattedPrice}`,
      "",
      "Acesse o painel do BarberTool para acompanhar sua agenda.",
    ].join("\n");

    const html = `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto; padding: 28px; border: 1px solid #ececec; border-radius: 16px; background-color: #ffffff; color: #111111;">
        <div style="border-bottom: 1px solid #f0f0f0; padding-bottom: 16px; margin-bottom: 20px;">
          <p style="margin: 0; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #666666; font-weight: 700;">BarberTool · ${escapeHtml(barbershopName)}</p>
          <h2 style="margin: 6px 0 0 0; font-size: 20px; color: #111111;">Novo Agendamento Online</h2>
        </div>

        <p style="font-size: 14px; line-height: 1.6; color: #333333; margin: 0 0 18px 0;">
          Um cliente acabou de reservar um horário pelo seu link público de agendamento:
        </p>

        <table style="width: 100%; border-collapse: collapse; font-size: 14px; background-color: #fafafa; border-radius: 12px; overflow: hidden;">
          <tr>
            <td style="padding: 10px 14px; border-bottom: 1px solid #eeeeee; color: #666666; font-weight: 600; width: 165px;">Cliente</td>
            <td style="padding: 10px 14px; border-bottom: 1px solid #eeeeee; color: #111111; font-weight: 600;">${escapeHtml(customerName)}</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; border-bottom: 1px solid #eeeeee; color: #666666; font-weight: 600;">Telefone / WhatsApp</td>
            <td style="padding: 10px 14px; border-bottom: 1px solid #eeeeee; color: #111111;">${escapeHtml(customerPhone)}</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; border-bottom: 1px solid #eeeeee; color: #666666; font-weight: 600;">Serviço</td>
            <td style="padding: 10px 14px; border-bottom: 1px solid #eeeeee; color: #111111;">${escapeHtml(serviceName)}</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; border-bottom: 1px solid #eeeeee; color: #666666; font-weight: 600;">Profissional</td>
            <td style="padding: 10px 14px; border-bottom: 1px solid #eeeeee; color: #111111;">${escapeHtml(barberName)}</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; border-bottom: 1px solid #eeeeee; color: #666666; font-weight: 600;">Data e hora</td>
            <td style="padding: 10px 14px; border-bottom: 1px solid #eeeeee; color: #111111; font-weight: 600;">${escapeHtml(formattedDateTime)}</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; border-bottom: 1px solid #eeeeee; color: #666666; font-weight: 600;">Duração</td>
            <td style="padding: 10px 14px; border-bottom: 1px solid #eeeeee; color: #111111;">${durationMinutes} min</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; color: #666666; font-weight: 600;">Valor</td>
            <td style="padding: 10px 14px; color: #111111; font-weight: 700;">${escapeHtml(formattedPrice)}</td>
          </tr>
        </table>

        <p style="font-size: 12px; color: #888888; margin: 20px 0 0 0; text-align: center;">
          Notificação automática enviada pelo BarberTool.
        </p>
      </div>
    `;

    const factory = customTransporterFactory || defaultTransporterFactory;
    const transporter = factory({ user: emailUser, pass: emailPass });

    await transporter.sendMail({
      from: `"BarberTool" <${emailUser}>`,
      to: recipient,
      subject,
      text,
      html,
    });

    console.log(
      `[EmailService] E-mail de novo agendamento enviado para ${recipient} (${serviceName} — ${formattedDateTime}).`
    );
    return { sent: true };
  } catch (err: any) {
    const reason = err?.message || String(err);
    console.error(
      `[EmailService] Falha ao enviar e-mail de novo agendamento para ${input?.to || "destinatário desconhecido"}: ${reason}`
    );
    return { sent: false };
  }
}
