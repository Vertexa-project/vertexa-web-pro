// Política de privacidade da plataforma Vertexa (pública, sem login). Exigida para publicar o app na Meta.
import { Link } from "react-router-dom";

import { LEGAL_EMAIL, LegalLayout } from "./LegalLayout";

export function PrivacyPage() {
  return (
    <LegalLayout title="Política de privacidade" updated="15/12/2026">
      <section>
        <h2>Quem trata os dados</h2>
        <p>A plataforma Vertexa (“Vertexa”) é o sistema que as clínicas usam para atender e acompanhar seus pacientes. O Vertexa trata os dados para manter a plataforma funcionando. Cada clínica decide como usa os dados dos seus pacientes dentro do sistema.</p>
      </section>
      <section>
        <h2>Quais dados coletamos</h2>
        <ul>
          <li>Profissionais e equipe da clínica: nome, e-mail, telefone, função e registro profissional, quando informado.</li>
          <li>Pacientes: nome, contato, data de nascimento, agendamentos, prontuário, exames, medidas, planos de treino e alimentação e demais informações que a clínica registra no atendimento.</li>
          <li>Mensagens do WhatsApp recebidas ou enviadas pela clínica, quando ela conecta o número ao Vertexa: texto, fotos, áudios, documentos, nome do perfil e número de telefone.</li>
          <li>Dados de uso da plataforma, como acessos e registros de segurança.</li>
        </ul>
      </section>
      <section>
        <h2>Para que usamos</h2>
        <p>Para o atendimento e o acompanhamento clínico: agendar consultas, registrar o atendimento, responder mensagens, enviar avisos e lembretes e acompanhar a evolução do paciente. Também para segurança, suporte e cobrança da plataforma. Não vendemos dados.</p>
      </section>
      <section>
        <h2>Com quem compartilhamos</h2>
        <p>Só com operadores necessários ao funcionamento do serviço:</p>
        <ul>
          <li>hospedagem e banco de dados da plataforma;</li>
          <li>Meta (WhatsApp), quando a clínica conecta o seu número;</li>
          <li>provedores de pagamento contratados pela clínica ou pelo Vertexa;</li>
          <li>provedores de inteligência artificial contratados pela clínica, nos recursos que ela decidir ligar.</li>
        </ul>
        <p>Esses operadores tratam os dados apenas para prestar o serviço. Também podemos informar dados quando a lei ou uma autoridade exigir.</p>
      </section>
      <section>
        <h2>Seus direitos (LGPD)</h2>
        <p>Pela Lei Geral de Proteção de Dados (Lei 13.709/2018), você pode pedir confirmação de que tratamos seus dados, acesso, correção, anonimização, portabilidade, informação sobre o compartilhamento, a eliminação dos dados e a revogação de consentimento. Para pedir a eliminação, veja a página de <Link to="/exclusao-de-dados">exclusão de dados</Link>.</p>
        <p>Se você é paciente, a clínica que atende você é a responsável pelos seus dados clínicos; podemos encaminhar o seu pedido a ela.</p>
      </section>
      <section>
        <h2>Segurança e guarda</h2>
        <p>Os dados ficam em ambiente protegido, com acesso restrito por perfil e por clínica. Guardamos os dados pelo tempo necessário para o serviço e pelos prazos que a lei exige, como os do prontuário.</p>
      </section>
      <section>
        <h2>Contato</h2>
        <p>Dúvidas e pedidos sobre privacidade: <a href={`mailto:${LEGAL_EMAIL}`}>{LEGAL_EMAIL}</a>.</p>
      </section>
    </LegalLayout>
  );
}
