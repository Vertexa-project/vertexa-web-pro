// Instruções de exclusão de dados (pública, sem login). Exigida para publicar o app na Meta.
import { Link } from "react-router-dom";

import { LEGAL_EMAIL, LegalLayout } from "./LegalLayout";

export function DataDeletionPage() {
  return (
    <LegalLayout title="Exclusão de dados" updated="15/12/2026">
      <section>
        <h2>Como pedir</h2>
        <p>Envie um e-mail para <a href={`mailto:${LEGAL_EMAIL}?subject=Exclus%C3%A3o%20de%20dados`}>{LEGAL_EMAIL}</a> com o assunto <strong>“Exclusão de dados”</strong>. No texto, informe seu nome completo, o e-mail ou o telefone usado no cadastro ou no WhatsApp e, se souber, o nome da clínica. Podemos pedir uma confirmação de identidade antes de apagar.</p>
        <p>Respondemos em até 15 dias.</p>
      </section>
      <section>
        <h2>O que é apagado</h2>
        <ul>
          <li>Dados de cadastro e de contato.</li>
          <li>Mensagens e arquivos do WhatsApp guardados no Vertexa.</li>
          <li>Dados de acesso e preferências da conta.</li>
          <li>Se o pedido for da clínica, a conexão com o WhatsApp e os tokens guardados.</li>
        </ul>
      </section>
      <section>
        <h2>O que a lei obriga a guardar</h2>
        <p>Alguns dados não podem ser apagados enquanto durar o prazo legal de guarda, como o prontuário do paciente e os documentos fiscais e financeiros. Esses dados ficam guardados com acesso restrito e são eliminados quando o prazo termina. Explicamos no retorno do seu pedido o que foi apagado e o que ficou, e por quê.</p>
      </section>
      <section>
        <h2>Mais informações</h2>
        <p>Veja também a <Link to="/privacidade">política de privacidade</Link>.</p>
      </section>
    </LegalLayout>
  );
}
