import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import type { Task, TaskProcess } from './model';
import { TaskQuestion, TaskActionBar, TaskForm, OptionGroup, type QuestionContext } from './TaskQuestion';
import { useQaField, clearQaDraft } from './qaDraft';

export type ApiRequest = (path: string, options?: RequestInit) => Promise<any>;

export { OptionGroup } from './TaskQuestion';

function ErrorMessage({ message }: { message: string | null }) {
  return message ? <p className="task-renderer-error" role="alert">{message}</p> : null;
}


type BaseRendererProps = {
  api: ApiRequest;
  task: Task;
  process: TaskProcess;
  draftKey?: string;
  onCompleted: (process: TaskProcess) => void;
  onSkipped: (process: TaskProcess) => void;
};

function usePhaseTelemetry(api: ApiRequest, processId: string) {
  return useCallback((index: number, stage: string) => {
    if (document.hidden || !document.getElementById('tarefas')?.classList.contains('active')) return;
    void api(`/api/task-processes/${processId}/analysis-activity`, {
      method: 'POST', body: JSON.stringify({ index, stage }),
    }).catch(() => { /* Telemetria nunca bloqueia a análise. */ });
  }, [api, processId]);
}

const LIMINAR_STAGES = ['Pedido de tutela', 'Decisão judicial', 'Resultado da análise'] as const;
const PAYMENT_STAGES = ['Situação do pagamento', 'Justificativa', 'Comprovante', 'Pendências', 'Bloqueio'] as const;

export function LiminarRenderer({ api, task, process, draftKey = '', onCompleted, onSkipped }: BaseRendererProps) {
  const [requested, setRequested] = useQaField<string | null>(draftKey, 'liminar.requested', null);
  const [decided, setDecided] = useQaField<string | null>(draftKey, 'liminar.decided', null);
  const [result, setResult] = useQaField<string | null>(draftKey, 'liminar.result', null);
  const [judgment, setJudgment] = useQaField<string | null>(draftKey, 'liminar.judgment', null);
  const decision = requested === 'nao' ? 'nao_solicitada' : requested === 'sim' && decided === 'sim' ? result : requested === 'sim' && decided === 'nao' && judgment ? judgment === 'sim' ? 'com_sentenca' : 'sem_decisao' : null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onPhaseEntered = usePhaseTelemetry(api, process.id);

  // O componente recebe key por processo e recupera seu rascunho local.

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!decision) {
      setError('Selecione o resultado da análise.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api(`/api/task-processes/${process.id}/${task.type}-analysis`, {
        method: 'POST',
        body: JSON.stringify({ decision, notes: null }),
      });
      clearQaDraft(draftKey);
      onCompleted(process);
    } catch (cause: any) {
      setError(cause?.message || 'Não foi possível salvar a análise.');
    } finally {
      setBusy(false);
    }
  };

  const skip = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/task-processes/${process.id}/skip`, { method: 'POST', body: '{}' });
      clearQaDraft(draftKey);
      onSkipped(process);
    } catch (cause: any) {
      setError(cause?.message || 'Não foi possível pular o processo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <TaskForm className="task-renderer-form" progressive stages={LIMINAR_STAGES} dynamicStages draftKey={draftKey} onSubmit={submit} onPhaseEntered={onPhaseEntered}>
      <TaskQuestion number="01" stage="Pedido de tutela" question="Há pedido de tutela antecipada na inicial desse processo?"><OptionGroup name="liminar-requested" value={requested} onChange={value => { setRequested(value); setDecided(null); setResult(null); setJudgment(null); }} disabled={busy} options={[{value:'sim',label:'Sim'},{value:'nao',label:'Não'}]}/></TaskQuestion>
      {requested === 'sim' ? <TaskQuestion number="02" stage="Decisão judicial" question="A tutela de urgência já foi decidida pelo juiz?"><OptionGroup name="liminar-decided" value={decided} onChange={value => { setDecided(value); setResult(null); setJudgment(null); }} disabled={busy} options={[{value:'sim',label:'Sim'},{value:'nao',label:'Não'}]}/></TaskQuestion> : null}
      {requested === 'sim' && decided === 'sim' ? <TaskQuestion number="03" stage="Resultado da análise" question="Qual foi a decisão do juiz sobre a tutela de urgência?"><OptionGroup name="liminar-result" value={result} onChange={setResult} disabled={busy} options={[{value:'deferida',label:'Deferida'},{value:'indeferida',label:'Indeferida'}]}/></TaskQuestion> : null}
      {requested === 'sim' && decided === 'nao' ? <TaskQuestion number="03" stage="Resultado da análise" question="Esse processo teve sentença?"><OptionGroup name="liminar-judgment" value={judgment} onChange={setJudgment} disabled={busy} options={[{value:'sim',label:'Sim'},{value:'nao',label:'Não'}]}/></TaskQuestion> : null}
      <ErrorMessage message={error} />
      <TaskActionBar busy={busy} onSkip={skip} ready={Boolean(decision)} />
    </TaskForm>
  );
}


// Resultado da consulta ao Benner no lote 'Validação de Pagamento', escrito
// como frase para o analista entender o porquê da tarefa antes de responder.
const BENNER_SITUATION: Record<string, string> = {
  liquidado_com_comprovante: 'está liquidado no Benner, com comprovante anexado',
  sem_comprovante: 'está liquidado no Benner, mas sem comprovante anexado',
  cancelado_ou_recusado: 'consta como cancelado ou recusado no Benner',
  pendente_de_pagamento: 'consta como pendente de pagamento no Benner',
};

export function paymentContext(process: TaskProcess): QuestionContext | null {
  const meta = process.source_metadata && typeof process.source_metadata === 'object' ? process.source_metadata : {};
  const custom = typeof meta.analyst_briefing === 'string' ? meta.analyst_briefing.trim() : '';
  const situation = BENNER_SITUATION[String(meta.route_reason || '')];
  if (!custom && !situation && !meta.payment_action_label) return null;
  const text = custom || <>Identificamos que esse pagamento <strong>{situation || 'foi consultado no Benner'}</strong>, e estamos com prazo de validação de comprovante aberto no CPJ.</>;
  const note = meta.payment_action_label ? <>Ação sugerida pelo Benner: <strong>{String(meta.payment_action_label)}</strong></> : null;
  return { text, note };
}

export function PaymentRenderer({ api, process, draftKey = '', onCompleted, onSkipped }: BaseRendererProps) {
  const preclassifiedRefusal = process.source_metadata?.route_reason === 'cancelado_ou_recusado';
  const [manualPaymentStatus, setPaymentStatus] = useQaField<string | null>(draftKey, 'payment.paymentStatus', null);
  const paymentStatus = preclassifiedRefusal ? 'nao_pago' : manualPaymentStatus;
  const [paidReceipt, setPaidReceipt] = useQaField<string | null>(draftKey, 'payment.paidReceipt', null);
  const [manifested, setManifested] = useQaField<string | null>(draftKey, 'payment.manifested', null);
  const [manifestationReason, setManifestationReason] = useQaField(draftKey, 'payment.manifestationReason', '');
  const [manualUnpaidStatus, setUnpaidStatus] = useQaField<string | null>(draftKey, 'payment.unpaidStatus', null);
  const unpaidStatus = preclassifiedRefusal ? 'negado_banco' : manualUnpaidStatus;
  const [requestedAgain, setRequestedAgain] = useQaField<string | null>(draftKey, 'payment.requestedAgain', null);
  const [nonpaymentReason, setNonpaymentReason] = useQaField(draftKey, 'payment.nonpaymentReason', '');
  const [hadBlock, setHadBlock] = useQaField<string | null>(draftKey, 'payment.hadBlock', null);
  const needsNonpaymentReason = paymentStatus === 'nao_pago' && (!preclassifiedRefusal || requestedAgain === 'false');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onPhaseEntered = usePhaseTelemetry(api, process.id);

  // O componente recebe key por processo e recupera seu rascunho local.

  const choosePaymentStatus = (value: string) => {
    setPaymentStatus(value);
    setPaidReceipt(null);
    setManifested(null);
    setManifestationReason('');
    setUnpaidStatus(null);
    setRequestedAgain(null);
    setNonpaymentReason('');
  };

  const buildPayload = () => {
    if (!paymentStatus) throw new Error('Informe se o pagamento foi efetuado.');
    if (hadBlock === null) throw new Error('Informe se houve bloqueio.');
    if (needsNonpaymentReason && (nonpaymentReason.trim().length < 6 || nonpaymentReason.trim().length > 2000)) throw new Error('Informe uma justificativa de 6 a 2000 caracteres.');

    const payload: Record<string, any> = {
      workflow_version: 2,
      payment_status: paymentStatus,
      paid_receipt: null,
      manifested_in_court: null,
      manifestation_reason: null,
      unpaid_status: null,
      requested_again: null,
      nonpayment_reason: needsNonpaymentReason ? nonpaymentReason.trim() : null,
      had_block: hadBlock === 'true',
      resolved_status: paymentStatus === 'pago' ? 'liquidado' : 'pagamento_recusado',
      liquidated_result: null,
      retry_decision: null,
      wrong_deadline_reason: null,
    };

    if (paymentStatus === 'pago') {
      if (!paidReceipt) throw new Error('Informe se há comprovante.');
      payload.paid_receipt = paidReceipt;
      payload.liquidated_result = paidReceipt;
      if (paidReceipt === 'com_comprovante') {
        if (manifested === null) throw new Error('Informe se o comprovante foi manifestado nos autos.');
        payload.manifested_in_court = manifested === 'true';
        if (manifested === 'false') {
          if (!manifestationReason.trim()) throw new Error('A justificativa é obrigatória quando ainda não houve manifestação.');
          payload.manifestation_reason = manifestationReason.trim();
        }
      }
    }

    if (paymentStatus === 'nao_pago') {
      if (!unpaidStatus) throw new Error('Informe a situação do pagamento não efetuado.');
      payload.unpaid_status = unpaidStatus;
      if (unpaidStatus === 'erro_emissao' || unpaidStatus === 'negado_banco') {
        if (requestedAgain === null) throw new Error('Informe se o pagamento foi solicitado novamente.');
        payload.requested_again = requestedAgain === 'true';
        payload.retry_decision = requestedAgain === 'true' ? 'solicitaremos_novamente' : 'nao_solicitaremos_novamente';
      }
    }
    return payload;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    let payload: Record<string, any>;
    try {
      payload = buildPayload();
    } catch (cause: any) {
      setError(cause?.message || 'Revise as respostas.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await api(`/api/task-processes/${process.id}/comprovante_pagamento-analysis`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      clearQaDraft(draftKey);
      onCompleted(process);
    } catch (cause: any) {
      setError(cause?.message || 'Não foi possível salvar a análise.');
    } finally {
      setBusy(false);
    }
  };

  const skip = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/task-processes/${process.id}/skip`, { method: 'POST', body: '{}' });
      clearQaDraft(draftKey);
      onSkipped(process);
    } catch (cause: any) {
      setError(cause?.message || 'Não foi possível pular o processo.');
    } finally {
      setBusy(false);
    }
  };

  const context = preclassifiedRefusal
    ? { text: 'Identificamos que o banco está solicitando que esse pagamento seja efetuado novamente.' }
    : paymentContext(process);

  const analysisReady = (() => { try { buildPayload(); return true; } catch { return false; } })();

  return (
    <TaskForm className="task-renderer-form" progressive stages={preclassifiedRefusal ? ['Pendências', 'Justificativa', 'Bloqueio'] : PAYMENT_STAGES} dynamicStages draftKey={draftKey} onSubmit={submit} onPhaseEntered={onPhaseEntered}>
      {!preclassifiedRefusal ? <TaskQuestion number="1" stage="Situação do pagamento" question={context ? 'Você confirma o pagamento desse processo?' : 'O pagamento foi efetivado?'} context={context}>

        <OptionGroup name="payment-status" value={paymentStatus} onChange={choosePaymentStatus} disabled={busy} options={[
          { value: 'pago', label: 'Sim', description: 'Pagamento efetivado' },
          { value: 'nao_pago', label: 'Não', description: 'Pagamento ainda não efetivado' },
        ]} />
      </TaskQuestion> : null}

      {!preclassifiedRefusal && paymentStatus === 'nao_pago' ? (
        <TaskQuestion number="2" stage="Justificativa" question="Por que o pagamento não foi efetuado?">
          <label className="task-text-field">
            <span>Justificativa</span>
            <textarea value={nonpaymentReason} disabled={busy} required minLength={6} maxLength={2000} rows={4} onChange={event => setNonpaymentReason(event.target.value)} />
          </label>
        </TaskQuestion>
      ) : null}

      {paymentStatus === 'pago' ? (
        <TaskQuestion number="2" stage="Comprovante" question="Você localizou o comprovante?">
          <OptionGroup name="paid-receipt" value={paidReceipt} onChange={value => { setPaidReceipt(value); setManifested(null); setManifestationReason(''); }} disabled={busy} options={[
            { value: 'com_comprovante', label: 'Sim', description: 'Comprovante localizado' },
            { value: 'sem_comprovante', label: 'Não', description: 'Comprovante não localizado' },
          ]} />
        </TaskQuestion>
      ) : null}

      {paymentStatus === 'pago' && paidReceipt === 'com_comprovante' ? (
        <TaskQuestion number="3" stage="Comprovante" question="O comprovante já foi apresentado nos autos?">
          <OptionGroup name="manifested" value={manifested} onChange={value => { setManifested(value); if (value === 'true') setManifestationReason(''); }} disabled={busy} options={[
            { value: 'true', label: 'Sim', description: 'Já foi manifestado nos autos' },
            { value: 'false', label: 'Não', description: 'Ainda não foi manifestado' },
          ]} />
        </TaskQuestion>
      ) : null}

      {paymentStatus === 'pago' && paidReceipt === 'com_comprovante' && manifested === 'false' ? (
        <TaskQuestion number="4" stage="Comprovante" question="Por que o comprovante ainda não foi apresentado nos autos?">
          <label className="task-text-field">
            <span>Justificativa <b>(obrigatório)</b></span>
            <textarea required value={manifestationReason} maxLength={2000} rows={3} disabled={busy} onChange={event => setManifestationReason(event.target.value)} placeholder="Informe por que o comprovante ainda não foi manifestado nos autos..." />
            <em>{manifestationReason.length}/2000</em>
          </label>
        </TaskQuestion>
      ) : null}

      {!preclassifiedRefusal && paymentStatus === 'nao_pago' ? (
        <TaskQuestion number="3" stage="Pendências" question="Em que situação está o pagamento?">
          <OptionGroup name="unpaid-status" value={unpaidStatus} onChange={value => { setUnpaidStatus(value); setRequestedAgain(null); }} disabled={busy} options={[
            { value: 'em_aprovacao', label: 'Em aprovação', description: 'Aguardando análise do banco' },
            { value: 'erro_emissao', label: 'Erro na emissão', description: 'Falha na geração do pagamento' },
            { value: 'negado_banco', label: 'Negado pelo banco', description: 'Pagamento recusado pelo banco' },
          ]} />
        </TaskQuestion>
      ) : null}

      {paymentStatus === 'nao_pago' && (unpaidStatus === 'erro_emissao' || unpaidStatus === 'negado_banco') ? (
        <TaskQuestion number={preclassifiedRefusal ? '1' : '4'} stage="Pendências" question={preclassifiedRefusal ? 'A nova solicitação de pagamento foi realizada?' : 'Já houve uma nova solicitação?'} context={preclassifiedRefusal ? context : undefined}>
          <OptionGroup name="requested-again" value={requestedAgain} onChange={value => { setRequestedAgain(value); if (preclassifiedRefusal && value === 'true') setNonpaymentReason(''); }} disabled={busy} options={[
            { value: 'true', label: 'Sim', description: 'Pagamento solicitado novamente' },
            { value: 'false', label: 'Não', description: 'Não houve nova solicitação' },
          ]} />
        </TaskQuestion>
      ) : null}

      {preclassifiedRefusal && requestedAgain === 'false' ? (
        <TaskQuestion number="2" stage="Justificativa" question="Por que a nova solicitação de pagamento não foi realizada?">
          <label className="task-text-field">
            <span>Justificativa</span>
            <textarea value={nonpaymentReason} disabled={busy} required minLength={6} maxLength={2000} rows={4} onChange={event => setNonpaymentReason(event.target.value)} />
          </label>
        </TaskQuestion>
      ) : null}

      <TaskQuestion number={preclassifiedRefusal ? (requestedAgain === 'false' ? '3' : '2') : paymentStatus === 'nao_pago' ? (unpaidStatus === 'erro_emissao' || unpaidStatus === 'negado_banco' ? '5' : '4') : paymentStatus === 'pago' && manifested === 'false' && paidReceipt === 'com_comprovante' ? '5' : paymentStatus === 'pago' && paidReceipt === 'com_comprovante' ? '4' : paymentStatus ? '3' : '2'} stage="Bloqueio" question="Houve bloqueio relacionado ao pagamento?">
        <OptionGroup name="had-block" value={hadBlock} onChange={setHadBlock} disabled={busy} options={[
          { value: 'true', label: 'Sim', description: 'Foi identificado bloqueio relacionado' },
          { value: 'false', label: 'Não', description: 'Não foi identificado bloqueio' },
        ]} />
      </TaskQuestion>


      <ErrorMessage message={error} />
      <TaskActionBar busy={busy} onSkip={skip} ready={analysisReady} />
    </TaskForm>
  );
}

const ROOT_CAUSES = [
  ['alega_nao_fez', 'Alega que não fez'],
  ['revisao_juros', 'Revisão de Juros'],
  ['exibitoria', 'Exibitória'],
  ['alteracao_domicilio_bancario', 'Alteração de Domicílio Bancário'],
  ['orgaos_protecao_credito', 'Órgãos de Proteção ao Crédito'],
  ['venda_enganosa', 'Venda Enganosa'],
] as const;

const OBF_TYPES = [
  ['nulidade', 'Nulidade'],
  ['exibicao', 'Exibição'],
  ['alteracao_domicilio_bancario', 'Alteração de domicílio bancário'],
  ['retirar_restricao_orgaos_protecao_credito', 'Retirar restrição dos órgãos de proteção ao crédito'],
  ['revisao_juros', 'Revisão de Juros'],
] as const;

const PRODUCTS = [
  ['cartao_rmc_rcc', 'Cartão RMC/RCC'],
  ['emprestimo_pessoal_consignado', 'Empréstimo Pessoal/Consignado'],
  ['seguro', 'Seguro'],
  ['tarifa', 'Tarifa'],
] as const;

const OBLIGATION_PREVIEW: Record<string, string> = {
  nulidade: 'Liquidaremos o contrato objeto da lide.',
  exibicao: 'Exibiremos os documentos ativos discutidos na lide.',
  alteracao_domicilio_bancario: 'Colocaremos uma trava nos nossos sistemas que impede o benefício de voltar ao Banco Agibank.',
  retirar_restricao_orgaos_protecao_credito: 'Procederemos com a retirada do nome da autora dos órgãos de proteção ao crédito.',
  revisao_juros: 'Liquidaremos o contrato.',
};

function moneyToApi(value: string) {
  return value.trim().replace(/R\$\s*/i, '').replace(/\./g, '').replace(',', '.');
}

function moneyNumber(value: string) {
  const normalized = moneyToApi(value);
  if (!normalized) return Number.NaN;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function currency(value: unknown) {
  if (value === null || value === undefined || value === '') return '—';
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value));
}

type AgreementRendererProps = {
  api: ApiRequest;
  task: Task;
  onServerProcess: (agreement: TaskProcess | null) => void;
  onAgreementCompleted: (previous: TaskProcess, next: TaskProcess | null) => void;
  onAgreementSkipped: (previous: TaskProcess, next: TaskProcess | null) => void;
};

export function AgreementRenderer({ api, task, onServerProcess, onAgreementCompleted, onAgreementSkipped }: AgreementRendererProps) {
  const [agreement, setAgreement] = useState<TaskProcess | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasAgreement, setHasAgreement] = useState<string | null>(null);
  const [hasJudgment, setHasJudgment] = useState<string | null>(null);
  const [hasImpediment, setHasImpediment] = useState<string | null>(null);
  const [hasDefense, setHasDefense] = useState<string | null>(null);
  const [rootCause, setRootCause] = useState('');
  const [hasObf, setHasObf] = useState<string | null>(null);
  const [obfType, setObfType] = useState('');
  const [product, setProduct] = useState('');
  const [suggestedAmount, setSuggestedAmount] = useState('');
  const [outstandingBalance, setOutstandingBalance] = useState('');
  const [needsSupport, setNeedsSupport] = useState(false);
  const [sentToPlatform, setSentToPlatform] = useState<string | null>(null);

  const resetDetails = () => {
    setRootCause(''); setHasObf(null); setObfType(''); setProduct(''); setSuggestedAmount(''); setOutstandingBalance(''); setSentToPlatform(null);
  };

  const resetAnswers = () => {
    setHasAgreement(null);
    setHasJudgment(null);
    setHasImpediment(null);
    setHasDefense(null);
    setRootCause('');
    setHasObf(null);
    setObfType('');
    setProduct('');
    setSuggestedAmount('');
    setOutstandingBalance('');
    setNeedsSupport(false);
    setSentToPlatform(null);
    setError(null);
  };

  useEffect(() => {
    let cancelled = false;
    setAgreement(null);
    setLoading(true);
    resetAnswers();
    api(`/api/tasks/${task.id}/next-agreement`, { method: 'POST', body: '{}' })
      .then(result => {
        if (cancelled) return;
        const next = (result?.agreement || null) as TaskProcess | null;
        setAgreement(next);
        onServerProcess(next);
      })
      .catch((cause: any) => {
        if (!cancelled) setError(cause?.message || 'Não foi possível carregar o próximo acordo.');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [task.id]);

  const hasAgreementBool = hasAgreement === null ? null : hasAgreement === 'true';
  const hasJudgmentBool = hasJudgment === null ? null : hasJudgment === 'true';
  const hasImpedimentBool = hasImpediment === null ? null : hasImpediment === 'true';
  const hasDefenseBool = hasDefense === null ? null : hasDefense === 'true';
  const hasObfBool = hasObf === null ? null : hasObf === 'true';
  const balance = moneyNumber(outstandingBalance);
  const balanceExceeded = Number.isFinite(balance) && balance > 15000;
  const preliminaryEligible = hasAgreementBool === false && hasJudgmentBool === false && hasImpedimentBool === false && hasDefenseBool === true;
  const fullyEligible = preliminaryEligible && Number.isFinite(balance) && balance <= 15000;

  const agreementReady = hasAgreementBool !== null
    && (hasAgreementBool || hasJudgmentBool !== null)
    && (hasAgreementBool || hasJudgmentBool || hasImpedimentBool !== null)
    && (hasAgreementBool || hasJudgmentBool || hasImpedimentBool || hasDefenseBool !== null)
    && (!preliminaryEligible || Boolean(rootCause && hasObfBool !== null && (!hasObfBool || obfType) && product && moneyToApi(suggestedAmount) && moneyToApi(outstandingBalance) && (!fullyEligible || sentToPlatform !== null)));


  const offer = useMemo(() => {
    const suggested = moneyNumber(suggestedAmount);
    const provision = Number(agreement?.provision_amount);
    return Number.isFinite(suggested) && Number.isFinite(provision) ? Math.min(suggested, provision) : null;
  }, [suggestedAmount, agreement?.provision_amount]);

  const setNextAgreement = (next: TaskProcess | null) => {
    setAgreement(next);
    resetAnswers();
    onServerProcess(next);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!agreement) return;
    if (hasAgreementBool === null
      || (hasAgreementBool === false && hasJudgmentBool === null)
      || (hasAgreementBool === false && hasJudgmentBool === false && hasImpedimentBool === null)
      || (hasAgreementBool === false && hasJudgmentBool === false && hasImpedimentBool === false && hasDefenseBool === null)) {
      setError('Responda às perguntas impeditivas antes de continuar.');
      return;
    }

    const payload: Record<string, any> = {
      has_agreement: hasAgreementBool,
      has_judgment: hasAgreementBool ? false : hasJudgmentBool,
      has_impediment_12: hasAgreementBool || hasJudgmentBool ? false : hasImpedimentBool,
      has_defense_presented: hasAgreementBool || hasJudgmentBool || hasImpedimentBool ? false : hasDefenseBool,
      needs_support: needsSupport,
    };

    if (!payload.has_agreement && !payload.has_judgment && !payload.has_impediment_12 && payload.has_defense_presented) {
      payload.root_cause = rootCause;
      payload.has_obf = hasObfBool;
      payload.obf_type = hasObfBool ? obfType : null;
      payload.product = product;
      const typed = moneyNumber(suggestedAmount);
      const provision = Number(agreement.provision_amount);
      payload.suggested_amount = Number.isFinite(typed) && Number.isFinite(provision) ? String(Math.min(typed, provision)) : moneyToApi(suggestedAmount);
      payload.outstanding_balance = moneyToApi(outstandingBalance);

      if (!payload.root_cause || payload.has_obf === null || (payload.has_obf && !payload.obf_type) || !payload.product || !payload.suggested_amount || !payload.outstanding_balance) {
        setError('Preencha os campos obrigatórios antes de continuar.');
        return;
      }
      if (fullyEligible) {
        if (sentToPlatform === null) {
          setError('Informe se o caso apto foi enviado para a plataforma.');
          return;
        }
        payload.sent_to_platform = sentToPlatform === 'true';
      }
    }

    setBusy(true);
    setError(null);
    try {
      const result = await api(`/api/task-processes/${agreement.id}/agreement-analysis`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const next = (result?.next_agreement || null) as TaskProcess | null;
      const previous = agreement;
      setNextAgreement(next);
      onAgreementCompleted(previous, next);
    } catch (cause: any) {
      setError(cause?.message || 'Não foi possível salvar a análise.');
    } finally {
      setBusy(false);
    }
  };

  const skip = async () => {
    if (!agreement) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api(`/api/task-processes/${agreement.id}/agreement-skip-next`, { method: 'POST', body: '{}' });
      const next = (result?.agreement || null) as TaskProcess | null;
      const previous = agreement;
      setNextAgreement(next);
      onAgreementSkipped(previous, next);
    } catch (cause: any) {
      setError(cause?.message || 'Não foi possível pular o processo.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <div className="task-renderer-state"><strong>Carregando processo</strong><span>Preparando o próximo acordo atribuído.</span></div>;
  if (!agreement && !error) return <div className="task-renderer-state"><strong>Fila concluída</strong><span>Não há outros acordos pendentes nesta tarefa.</span></div>;

  return (
    <TaskForm className="task-renderer-form" onSubmit={submit}>

      <div className="agreement-process-context">Provisão: {currency(agreement?.provision_amount)}</div><div className="agreement-screening">
      <TaskQuestion number="1" question="Já existe acordo neste processo?">
        <OptionGroup name="has-agreement" value={hasAgreement} onChange={value => { resetDetails(); setHasAgreement(value); setHasJudgment(null); setHasImpediment(null); setHasDefense(null); }} disabled={busy} options={[
          { value: 'true', label: 'Sim' }, { value: 'false', label: 'Não' },
        ]} />
      </TaskQuestion>

      {hasAgreementBool === false ? <TaskQuestion number="2" question="Já foi proferida sentença?"><OptionGroup name="has-judgment" value={hasJudgment} onChange={value => { resetDetails(); setHasJudgment(value); setHasImpediment(null); setHasDefense(null); }} disabled={busy} options={[{ value: 'true', label: 'Sim' }, { value: 'false', label: 'Não' }]} /></TaskQuestion> : null}
      {hasAgreementBool === false && hasJudgmentBool === false ? <TaskQuestion number="3" question="Há Termo de Impedimento 12?"><OptionGroup name="has-impediment" value={hasImpediment} onChange={value => { resetDetails(); setHasImpediment(value); setHasDefense(null); }} disabled={busy} options={[{ value: 'true', label: 'Sim' }, { value: 'false', label: 'Não' }]} /></TaskQuestion> : null}
      {hasAgreementBool === false && hasJudgmentBool === false && hasImpedimentBool === false ? <TaskQuestion number="4" question="A defesa já foi apresentada nos autos?"><OptionGroup name="has-defense" value={hasDefense} onChange={value => { resetDetails(); setHasDefense(value); }} disabled={busy} options={[{ value: 'true', label: 'Sim' }, { value: 'false', label: 'Não' }]} /></TaskQuestion> : null}

      </div>


      {preliminaryEligible ? (
        <div className="agreement-fields">
          <label className="task-select-field"><span>Causa raiz</span><select value={rootCause} disabled={busy} onChange={event => setRootCause(event.target.value)}><option value="">Selecione</option>{ROOT_CAUSES.map(([optionValue, label]) => <option value={optionValue} key={optionValue}>{label}</option>)}</select></label>
          <TaskQuestion number="5" question="Há obrigação de fazer (OBF)?"><OptionGroup name="has-obf" value={hasObf} onChange={value => { setHasObf(value); if (value === 'false') setObfType(''); }} disabled={busy} options={[{ value: 'true', label: 'Sim' }, { value: 'false', label: 'Não' }]} /></TaskQuestion>
          {hasObfBool === true ? <label className="task-select-field"><span>Tipo de OBF</span><select value={obfType} disabled={busy} onChange={event => setObfType(event.target.value)}><option value="">Selecione</option>{OBF_TYPES.map(([optionValue, label]) => <option value={optionValue} key={optionValue}>{label}</option>)}</select>{obfType ? <small>{OBLIGATION_PREVIEW[obfType]}</small> : null}</label> : null}
          <label className="task-select-field"><span>Produto</span><select value={product} disabled={busy} onChange={event => setProduct(event.target.value)}><option value="">Selecione</option>{PRODUCTS.map(([optionValue, label]) => <option value={optionValue} key={optionValue}>{label}</option>)}</select></label>
          <div className="agreement-money-grid">
            <label className="task-text-field"><span>Valor sugerido</span><input value={suggestedAmount} inputMode="decimal" disabled={busy} onChange={event => setSuggestedAmount(event.target.value)} placeholder="0,00" />{offer !== null ? <small>Valor à ofertar: {currency(offer)}</small> : null}</label>
            <label className="task-text-field"><span>Saldo devedor</span><input value={outstandingBalance} inputMode="decimal" disabled={busy} onChange={event => { setOutstandingBalance(event.target.value); setSentToPlatform(null); }} placeholder="0,00" />{balanceExceeded ? <small className="field-danger">Saldo acima de R$ 15.000,00 torna o processo inapto.</small> : null}</label>
          </div>
          {fullyEligible ? <TaskQuestion number="6" question="Enviado para a plataforma?"><OptionGroup name="sent-platform" value={sentToPlatform} onChange={setSentToPlatform} disabled={busy} options={[{ value: 'true', label: 'Sim' }, { value: 'false', label: 'Não' }]} /></TaskQuestion> : null}

        </div>
      ) : null}

      <label className="task-check-field"><input type="checkbox" checked={needsSupport} disabled={busy} onChange={event => setNeedsSupport(event.target.checked)} /><span>Preciso de Apoio</span></label>
      <ErrorMessage message={error} />

      {agreement ? <TaskActionBar busy={busy} onSkip={skip} ready={agreementReady} /> : null}
    </TaskForm>
  );
}

export function UnsupportedRenderer({ task }: { task: Task }) {
  return <div className="task-renderer-state"><strong>Esta tarefa ainda não tem um formulário de análise</strong><span>Não é possível concluir este tipo de tarefa por aqui. Consulte a equipe responsável pelo fluxo.</span></div>;
}
