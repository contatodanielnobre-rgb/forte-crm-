export const metadata = { title: "Política de Privacidade" };

/** Página pública exigida pelo Google para a tela de consentimento OAuth (Google Agenda). */
export default function PrivacyPage() {
  return (
    <main className="max-w-2xl mx-auto px-6 py-12 text-sm leading-relaxed">
      <h1 className="text-2xl font-semibold mb-1">Política de Privacidade — FORTE CRM</h1>
      <p className="text-muted mb-8">Forte Company · contato: contatodanielnobre@gmail.com · atualizada em 1º de dezembro de 2026</p>

      <h2 className="text-base font-semibold mt-6 mb-2">O que é o FORTE CRM</h2>
      <p>O FORTE CRM é o sistema interno de gestão comercial e operacional da Forte Company, usado apenas pela equipe da empresa. O acesso exige login com e-mail e senha.</p>

      <h2 className="text-base font-semibold mt-6 mb-2">Integração com o Google Agenda</h2>
      <p>Cada membro da equipe pode, se quiser, conectar a própria conta Google em “Meu perfil”. Com essa autorização, o FORTE CRM:</p>
      <ul className="list-disc pl-5 my-2 space-y-1">
        <li>lê o endereço de e-mail da conta Google conectada, apenas para mostrar qual conta está vinculada;</li>
        <li>cria, atualiza e remove, na agenda dessa pessoa, os eventos correspondentes aos compromissos em que ela é responsável no CRM, incluindo o link do Google Meet quando o compromisso não tem link próprio.</li>
      </ul>
      <p>O FORTE CRM não lê, copia nem armazena outros eventos da sua agenda, e não acessa e-mails, contatos ou arquivos do Google.</p>

      <h2 className="text-base font-semibold mt-6 mb-2">Armazenamento e compartilhamento</h2>
      <p>Os tokens de acesso do Google ficam guardados no banco de dados do CRM de forma criptografada e são usados só para as ações acima. Os dados obtidos das APIs do Google não são vendidos, compartilhados com terceiros nem usados para publicidade ou para treinar modelos de IA.</p>
      <p className="mt-2">O uso e a transferência, pelo FORTE CRM, de informações recebidas das APIs do Google seguem a <a className="underline" href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">Política de Dados do Usuário dos Serviços de API do Google</a>, incluindo os requisitos de Uso Limitado.</p>

      <h2 className="text-base font-semibold mt-6 mb-2">Como desconectar</h2>
      <p>Você pode desconectar a qualquer momento em “Meu perfil → Google Agenda → Desconectar”, ou removendo o acesso do FORTE CRM em <a className="underline" href="https://myaccount.google.com/permissions" target="_blank" rel="noreferrer">myaccount.google.com/permissions</a>. Ao desconectar, os tokens são apagados do CRM; os eventos já criados continuam na sua agenda.</p>
    </main>
  );
}
