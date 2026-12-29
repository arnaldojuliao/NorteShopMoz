package mz.norteshopmoz.api.repository;

import java.util.List;
import java.util.Optional;
import mz.norteshopmoz.api.domain.PushSubscription;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PushSubscriptionRepository extends JpaRepository<PushSubscription, Long> {

    List<PushSubscription> findByUserId(String userId);

    Optional<PushSubscription> findByEndpoint(String endpoint);

    @Modifying
    @Query("delete from PushSubscription p where p.userId = :userId and p.endpoint = :endpoint")
    int deleteByUserIdAndEndpoint(@Param("userId") String userId, @Param("endpoint") String endpoint);

    void deleteByEndpoint(String endpoint);

    /** Subscrições de contas que já não existem (limpeza de dados órfãos). */
    @Modifying(clearAutomatically = true)
    @Query("delete from PushSubscription p where p.userId not in (select u.id from UserAccount u)")
    int deleteOrphans();
}
