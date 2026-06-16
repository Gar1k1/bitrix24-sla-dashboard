import { useEffect, useState, useCallback } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useToast } from '../hooks/useToast';
import { fetchCommunications, buildParams } from '../lib/api';
import CommunicationsTable from '../components/CommunicationsTable';

export default function Communications() {
  const { period, status, operatorId, refreshNonce } = useOutletContext();
  const toast = useToast();

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = buildParams(period, status, operatorId);
      const data = await fetchCommunications({ ...params, pageSize: 200 });
      setRows(data.rows);
    } catch (e) {
      const msg = e.response?.data?.error || e.message;
      setError(msg);
      toast.error(`Ошибка загрузки: ${msg}`);
    } finally {
      setLoading(false);
    }
  }, [period, status, operatorId, toast]);

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, status, operatorId, refreshNonce]);

  return (
    <div className="space-y-6">
      {error && !loading && (
        <div className="card bg-rose-50 border-rose-200 text-rose-700">
          <p className="font-medium">Ошибка загрузки</p>
          <p className="text-sm mt-1">{error}</p>
        </div>
      )}

      <CommunicationsTable rows={rows} loading={loading} />
    </div>
  );
}
